import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import ffmpegStatic from 'ffmpeg-static';
import sharp from 'sharp';
import pool from './db';
import { formatTamilDateAndDay } from './tamilDate';

const execFileAsync = promisify(execFile);

interface JobRow extends RowDataPacket {
  id: number;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  title: string | null;
  status: string;
  created_at: string | Date | null;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  transit_date: string | null;
}

interface SceneRow extends RowDataPacket {
  id: number;
  job_id: number;
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
  audio_path: string | null;
  duration_seconds: number | null;
}

function resolveFfmpegPath(): string {
  if (ffmpegStatic && fs.existsSync(ffmpegStatic)) {
    return ffmpegStatic;
  }
  const binaryName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const fallback = path.join(process.cwd(), 'node_modules', 'ffmpeg-static', binaryName);
  if (fs.existsSync(fallback)) {
    return fallback;
  }
  throw new Error('FFmpeg binary not found. Ensure ffmpeg-static is installed.');
}

async function runFfmpeg(ffmpegPath: string, args: string[]) {
  await execFileAsync(ffmpegPath, args, {
    maxBuffer: 10 * 1024 * 1024,
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapTextLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        if (lines.length >= maxLines) break;
      }
      current = word;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,!?]+$/, '')}...`;
  }

  return lines;
}

function buildSlideSvg(params: {
  width: number;
  height: number;
  isShorts: boolean;
  sceneNumber: number;
  totalScenes: number;
  rasiName: string;
  transitLabel: string;
  tamilDateLabel: string;
  tamilScript: string;
}): string {
  const { width, height, isShorts, sceneNumber, totalScenes, rasiName, transitLabel, tamilDateLabel, tamilScript } = params;

  const padX = isShorts ? 84 : 130;
  const cardTop = isShorts ? 260 : 170;
  const cardHeight = isShorts ? 1380 : 740;
  const cardWidth = width - padX * 2;

  const titleFontSize = isShorts ? 58 : 62;
  const bodyFontSize = isShorts ? 38 : 34;
  const lineHeight = isShorts ? 60 : 54;
  const maxCharsPerLine = isShorts ? 32 : 56;
  const maxLines = isShorts ? 14 : 8;

  const wrappedLines = wrapTextLines(tamilScript, maxCharsPerLine, maxLines);

  const textStartY = cardTop + (isShorts ? 310 : 265);
  const tspanLines = wrappedLines
    .map((line, i) => {
      const y = textStartY + i * lineHeight;
      return `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="Nirmala UI, sans-serif" font-size="${bodyFontSize}" fill="#F3F4F6">${escapeXml(line)}</text>`;
    })
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#090B1A"/>
      <stop offset="50%" stop-color="#1A1138"/>
      <stop offset="100%" stop-color="#0C192C"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#FDE68A"/>
      <stop offset="50%" stop-color="#F59E0B"/>
      <stop offset="100%" stop-color="#FDE68A"/>
    </linearGradient>
  </defs>

  <rect width="${width}" height="${height}" fill="url(#bgGrad)"/>

  <!-- Subtle cosmic rings -->
  <circle cx="${width / 2}" cy="${height / 2}" r="${isShorts ? 480 : 440}" fill="none" stroke="#F59E0B" stroke-opacity="0.09" stroke-width="2"/>
  <circle cx="${width / 2}" cy="${height / 2}" r="${isShorts ? 360 : 320}" fill="none" stroke="#A78BFA" stroke-opacity="0.10" stroke-width="1.5" stroke-dasharray="8 10"/>

  <!-- Top Badge -->
  <rect x="${width / 2 - 280}" y="${isShorts ? 120 : 64}" width="560" height="58" rx="29" fill="#1F1646" stroke="#F59E0B" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="${width / 2}" y="${isShorts ? 158 : 102}" text-anchor="middle" font-family="Nirmala UI, sans-serif" font-size="24" font-weight="600" fill="#FDE68A">
    ${escapeXml(transitLabel)}  •  ${sceneNumber} / ${totalScenes}
  </text>

  <!-- Main Card -->
  <rect x="${padX}" y="${cardTop}" width="${cardWidth}" height="${cardHeight}" rx="32" fill="#0F1329" fill-opacity="0.88" stroke="#F59E0B" stroke-opacity="0.35" stroke-width="2"/>

  <!-- Rasi / Section Heading -->
  <text x="${width / 2}" y="${cardTop + (isShorts ? 115 : 100)}" text-anchor="middle" font-family="Nirmala UI, sans-serif" font-size="${titleFontSize}" font-weight="700" fill="url(#goldGrad)">
    ${escapeXml(rasiName)}
  </text>

  <!-- Tamil Date & Day -->
  <text x="${width / 2}" y="${cardTop + (isShorts ? 168 : 148)}" text-anchor="middle" font-family="Nirmala UI, sans-serif" font-size="${isShorts ? 28 : 26}" font-weight="600" fill="#93C5FD">
    ${escapeXml(tamilDateLabel)}
  </text>

  <!-- Divider -->
  <line x1="${padX + 80}" y1="${cardTop + (isShorts ? 205 : 180)}" x2="${width - padX - 80}" y2="${cardTop + (isShorts ? 205 : 180)}" stroke="#F59E0B" stroke-opacity="0.3" stroke-width="2"/>

  <!-- Script Excerpt -->
  ${tspanLines}

  <!-- Footer -->
  <text x="${width / 2}" y="${height - (isShorts ? 95 : 52)}" text-anchor="middle" font-family="Nirmala UI, sans-serif" font-size="22" fill="#9CA3AF">
    வேத ஜோதிட பலன்கள் • Astro Video Studio
  </text>
</svg>`;
}

export async function renderVideoForJob(jobId: number) {
  const ffmpegPath = resolveFfmpegPath();

  const [jobs] = await pool.query<JobRow[]>(
    `SELECT j.*, t.planet_name, t.from_rasi, t.to_rasi, t.transit_date
     FROM video_jobs j
     LEFT JOIN planetary_transits t ON j.transit_id = t.id
     WHERE j.id = ?
     LIMIT 1`,
    [jobId]
  );

  if (!jobs.length) {
    throw new Error(`Job #${jobId} not found`);
  }
  const job = jobs[0];

  const [scenes] = await pool.query<SceneRow[]>(
    `SELECT id, job_id, scene_number, rasi_name, tamil_script, audio_path, duration_seconds
     FROM video_scenes
     WHERE job_id = ?
     ORDER BY scene_number ASC`,
    [jobId]
  );

  if (!scenes.length) {
    throw new Error(`No scenes found for job #${jobId}. Generate script & audio first.`);
  }

  for (const scene of scenes) {
    if (!scene.audio_path) {
      throw new Error(`Scene ${scene.scene_number} is missing audio_path.`);
    }
    const audioFullPath = path.join(process.cwd(), 'public', scene.audio_path.replace(/^\/+/, ''));
    if (!fs.existsSync(audioFullPath)) {
      throw new Error(`Audio file missing on disk: ${scene.audio_path}`);
    }
  }

  await pool.query<ResultSetHeader>(
    `UPDATE video_jobs SET status = 'RENDERING' WHERE id = ?`,
    [jobId]
  );

  const isShorts = job.video_format === 'SHORTS_1M';
  const width = isShorts ? 1080 : 1920;
  const height = isShorts ? 1920 : 1080;

  const videoDir = path.join(process.cwd(), 'public', 'videos', `job_${jobId}`);
  const tempDir = path.join(videoDir, 'temp_render');
  fs.mkdirSync(tempDir, { recursive: true });

  const transitLabel = job.planet_name
    ? `${job.planet_name} பெயர்ச்சி`
    : 'ராசி பலன்கள்';
  const tamilDateLabel = formatTamilDateAndDay(job.transit_date || job.created_at || new Date());

  const outputFileName = 'output.mp4';
  const outputFullPath = path.join(videoDir, outputFileName);
  const publicOutputPath = `/videos/job_${jobId}/${outputFileName}`;

  try {
    const segmentPaths: string[] = [];

    for (const scene of scenes) {
      const padded = String(scene.scene_number).padStart(2, '0');
      const slidePath = path.join(tempDir, `slide_${padded}.png`);
      const segmentPath = path.join(tempDir, `segment_${padded}.mp4`);
      const audioFullPath = path.join(process.cwd(), 'public', scene.audio_path!.replace(/^\/+/, ''));

      const svg = buildSlideSvg({
        width,
        height,
        isShorts,
        sceneNumber: scene.scene_number,
        totalScenes: scenes.length,
        rasiName: scene.rasi_name,
        transitLabel,
        tamilDateLabel,
        tamilScript: scene.tamil_script,
      });

      await sharp(Buffer.from(svg)).png().toFile(slidePath);

      await runFfmpeg(ffmpegPath, [
        '-y',
        '-loop', '1',
        '-i', slidePath,
        '-i', audioFullPath,
        '-vf', `scale=${width}:${height},format=yuv420p`,
        '-c:v', 'libx264',
        '-tune', 'stillimage',
        '-preset', 'veryfast',
        '-crf', '23',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        '-ac', '2',
        '-shortest',
        segmentPath,
      ]);

      segmentPaths.push(segmentPath);
    }

    if (segmentPaths.length === 1) {
      fs.copyFileSync(segmentPaths[0], outputFullPath);
    } else {
      const concatListPath = path.join(tempDir, 'concat.txt');
      const concatContent = segmentPaths
        .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
        .join('\n');
      fs.writeFileSync(concatListPath, concatContent, 'utf8');

      await runFfmpeg(ffmpegPath, [
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatListPath,
        '-c', 'copy',
        outputFullPath,
      ]);
    }

    await pool.query<ResultSetHeader>(
      `UPDATE video_jobs SET status = 'COMPLETED', output_path = ? WHERE id = ?`,
      [publicOutputPath, jobId]
    );

    return {
      success: true,
      jobId,
      format: job.video_format,
      totalScenes: scenes.length,
      outputPath: publicOutputPath,
    };
  } catch (error) {
    await pool.query<ResultSetHeader>(
      `UPDATE video_jobs SET status = 'FAILED' WHERE id = ?`,
      [jobId]
    );
    throw error;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
