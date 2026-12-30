import fs from 'fs';
import path from 'path';
import { google } from 'googleapis';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from './db';
import { ensureSchema } from './schema';

const YOUTUBE_SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
];

interface OAuthTokenRow extends RowDataPacket {
  provider: string;
  refresh_token: string;
  access_token: string | null;
  expiry_date: number | null;
  channel_title: string | null;
  updated_at: string;
}

interface JobForUploadRow extends RowDataPacket {
  id: number;
  title: string | null;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  status: string;
  output_path: string | null;
  script_approved: number | boolean;
  youtube_description: string | null;
  youtube_tags: string | null;
  youtube_privacy: 'private' | 'unlisted' | 'public';
  youtube_publish_at: string | null;
}

export function isYouTubeConfigured(): boolean {
  return Boolean(process.env.YOUTUBE_CLIENT_ID && process.env.YOUTUBE_CLIENT_SECRET);
}

function getOAuthClient() {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const redirectUri =
    process.env.YOUTUBE_REDIRECT_URI || 'http://localhost:3000/api/youtube/callback';

  if (!clientId || !clientSecret) {
    throw new Error(
      'YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET must be set in .env.local.'
    );
  }

  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

export function getYouTubeAuthUrl(): string {
  const oauth2Client = getOAuthClient();
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: YOUTUBE_SCOPES,
  });
}

export async function handleYouTubeCallback(code: string) {
  await ensureSchema();
  const oauth2Client = getOAuthClient();
  const { tokens } = await oauth2Client.getToken(code);

  if (!tokens.refresh_token) {
    // Preserve existing refresh_token if Google didn't return a new one
    const [existing] = await pool.query<OAuthTokenRow[]>(
      `SELECT refresh_token FROM oauth_tokens WHERE provider = 'youtube' LIMIT 1`
    );
    if (!existing.length) {
      throw new Error(
        'Google did not return a refresh_token. Please revoke app access in Google Account and reconnect.'
      );
    }
    tokens.refresh_token = existing[0].refresh_token;
  }

  oauth2Client.setCredentials(tokens);

  let channelTitle: string | null = null;
  try {
    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
    const channelRes = await youtube.channels.list({
      part: ['snippet'],
      mine: true,
    });
    channelTitle = channelRes.data.items?.[0]?.snippet?.title ?? null;
  } catch {
    // Non-fatal: upload scope alone still works even if channel title lookup fails
  }

  await pool.query<ResultSetHeader>(
    `INSERT INTO oauth_tokens (provider, refresh_token, access_token, expiry_date, channel_title)
     VALUES ('youtube', ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       refresh_token = VALUES(refresh_token),
       access_token = VALUES(access_token),
       expiry_date = VALUES(expiry_date),
       channel_title = COALESCE(VALUES(channel_title), channel_title)`,
    [
      tokens.refresh_token,
      tokens.access_token ?? null,
      tokens.expiry_date ?? null,
      channelTitle,
    ]
  );

  return { channelTitle };
}

export async function getYouTubeConnectionStatus() {
  await ensureSchema();
  const configured = isYouTubeConfigured();
  const [rows] = await pool.query<OAuthTokenRow[]>(
    `SELECT channel_title, updated_at FROM oauth_tokens WHERE provider = 'youtube' LIMIT 1`
  );

  return {
    configured,
    connected: rows.length > 0,
    channelTitle: rows[0]?.channel_title ?? null,
    updatedAt: rows[0]?.updated_at ?? null,
  };
}

export async function uploadJobToYouTube(
  jobId: number,
  overrideOptions?: {
    privacy?: 'private' | 'unlisted' | 'public';
    publishAt?: string | null;
  }
) {
  await ensureSchema();

  const [tokenRows] = await pool.query<OAuthTokenRow[]>(
    `SELECT refresh_token, access_token, expiry_date
     FROM oauth_tokens
     WHERE provider = 'youtube'
     LIMIT 1`
  );
  if (!tokenRows.length) {
    throw new Error('YouTube is not connected. Click "Connect YouTube" in the dashboard first.');
  }

  const [jobs] = await pool.query<JobForUploadRow[]>(
    `SELECT id, title, video_format, status, output_path, script_approved,
            youtube_description, youtube_tags, youtube_privacy, youtube_publish_at
     FROM video_jobs
     WHERE id = ?
     LIMIT 1`,
    [jobId]
  );
  if (!jobs.length) {
    throw new Error('Job not found');
  }
  const job = jobs[0];

  if (!job.script_approved) {
    throw new Error('Astrologer verification is required before publishing to YouTube.');
  }
  if (!job.output_path) {
    throw new Error('Rendered MP4 not found. Generate audio and render the video first.');
  }

  const relativePath = job.output_path.replace(/^\/+/, '');
  const fullVideoPath = path.join(process.cwd(), 'public', relativePath);
  if (!fs.existsSync(fullVideoPath)) {
    throw new Error(`Video file missing on disk: ${job.output_path}`);
  }

  const oauth2Client = getOAuthClient();
  oauth2Client.setCredentials({
    refresh_token: tokenRows[0].refresh_token,
    access_token: tokenRows[0].access_token ?? undefined,
    expiry_date: tokenRows[0].expiry_date ?? undefined,
  });

  const youtube = google.youtube({ version: 'v3', auth: oauth2Client });

  const requestedPrivacy = overrideOptions?.privacy ?? job.youtube_privacy ?? 'private';
  const rawPublishAt =
    overrideOptions?.publishAt !== undefined ? overrideOptions.publishAt : job.youtube_publish_at;

  let publishAtIso: string | undefined;
  if (rawPublishAt) {
    const parsedDate = new Date(rawPublishAt);
    if (!Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now()) {
      publishAtIso = parsedDate.toISOString();
    }
  }

  // YouTube API requires privacyStatus = 'private' when publishAt is specified
  const finalPrivacy = publishAtIso ? 'private' : requestedPrivacy;

  // YouTube forbids '<' and '>' in snippet.title and enforces max 100 characters
  const rawTitle = (job.title || `Astrology Video #${job.id}`)
    .replace(/->/g, '→')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const baseTitle = (rawTitle || `Astrology Video #${job.id}`).slice(0, 100).trim();
  const tags = (job.youtube_tags || 'Tamil Astrology, Rasi Palan')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 15);

  const descriptionBase = (job.youtube_description || baseTitle)
    .replace(/->/g, '→')
    .replace(/[<>]/g, '')
    .trim();
  const description =
    job.video_format === 'SHORTS_1M' && !descriptionBase.toLowerCase().includes('#shorts')
      ? `${descriptionBase}\n\n#shorts #TamilAstrology #RasiPalan`
      : descriptionBase;

  const res = await youtube.videos.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: {
        title: baseTitle,
        description,
        tags,
        categoryId: '22',
        defaultLanguage: 'ta',
        defaultAudioLanguage: 'ta',
      },
      status: {
        privacyStatus: finalPrivacy,
        ...(publishAtIso ? { publishAt: publishAtIso } : {}),
        selfDeclaredMadeForKids: false,
      },
    },
    media: {
      body: fs.createReadStream(fullVideoPath),
    },
  });

  const videoId = res.data.id;
  if (!videoId) {
    throw new Error('YouTube upload succeeded but did not return a video ID.');
  }

  const youtubeUrl = `https://youtu.be/${videoId}`;

  await pool.query<ResultSetHeader>(
    `UPDATE video_jobs
     SET status = 'PUBLISHED',
         youtube_privacy = ?,
         youtube_video_id = ?,
         youtube_url = ?,
         published_at = NOW()
     WHERE id = ?`,
    [finalPrivacy, videoId, youtubeUrl, jobId]
  );

  return {
    success: true,
    jobId,
    videoId,
    youtubeUrl,
    privacyStatus: finalPrivacy,
    publishAt: publishAtIso ?? null,
  };
}
