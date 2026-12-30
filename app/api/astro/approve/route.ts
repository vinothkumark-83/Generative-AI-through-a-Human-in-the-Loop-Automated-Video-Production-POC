import { NextResponse } from 'next/server';
import type { ResultSetHeader } from 'mysql2';
import pool from '@/lib/db';
import { ensureSchema } from '@/lib/schema';
import { generateAudioOnlyForJob } from '@/lib/scriptAndAudio';
import { renderVideoForJob } from '@/lib/videoRenderer';
import { uploadJobToYouTube } from '@/lib/youtube';

interface ApproveRequestBody {
  jobId?: number;
  scenes?: Array<{ id: number; tamil_script: string }>;
  title?: string;
  youtube_description?: string;
  youtube_tags?: string;
  youtube_privacy?: 'private' | 'unlisted' | 'public';
  youtube_publish_at?: string | null;
  autoRender?: boolean;
  autoPublish?: boolean;
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json()) as ApproveRequestBody;
    const jobId = Number(body.jobId);

    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Valid jobId is required' },
        { status: 400 }
      );
    }

    // 1. Save any astrologer edits to scenes & YouTube metadata, and mark script_approved = TRUE
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      if (Array.isArray(body.scenes)) {
        for (const scene of body.scenes) {
          if (scene.id && typeof scene.tamil_script === 'string') {
            const cleaned = scene.tamil_script.replace(/[*#]/g, '').trim();
            await connection.query<ResultSetHeader>(
              `UPDATE video_scenes SET tamil_script = ? WHERE id = ? AND job_id = ?`,
              [cleaned, scene.id, jobId]
            );
          }
        }
      }

      const updates: string[] = ['script_approved = TRUE', 'approved_at = NOW()'];
      const values: Array<string | null> = [];

      if (typeof body.title === 'string' && body.title.trim()) {
        updates.push('title = ?');
        values.push(body.title.trim());
      }
      if (typeof body.youtube_description === 'string') {
        updates.push('youtube_description = ?');
        values.push(body.youtube_description.trim());
      }
      if (typeof body.youtube_tags === 'string') {
        updates.push('youtube_tags = ?');
        values.push(body.youtube_tags.slice(0, 480).trim());
      }
      if (
        body.youtube_privacy === 'private' ||
        body.youtube_privacy === 'unlisted' ||
        body.youtube_privacy === 'public'
      ) {
        updates.push('youtube_privacy = ?');
        values.push(body.youtube_privacy);
      }
      if (body.youtube_publish_at !== undefined) {
        updates.push('youtube_publish_at = ?');
        values.push(
          body.youtube_publish_at
            ? body.youtube_publish_at.replace('T', ' ').slice(0, 19)
            : null
        );
      }

      values.push(String(jobId));
      await connection.query<ResultSetHeader>(
        `UPDATE video_jobs SET ${updates.join(', ')} WHERE id = ?`,
        values
      );

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }

    // 2. Generate Edge TTS audio from the verified script
    const audioResult = await generateAudioOnlyForJob(jobId);

    // 3. Optionally render MP4
    let renderResult: Awaited<ReturnType<typeof renderVideoForJob>> | null = null;
    if (body.autoRender !== false) {
      renderResult = await renderVideoForJob(jobId);
    }

    // 4. Optionally publish directly to YouTube
    let youtubeResult: Awaited<ReturnType<typeof uploadJobToYouTube>> | null = null;
    if (body.autoPublish === true) {
      if (!renderResult) {
        throw new Error('Cannot auto-publish to YouTube without rendering the MP4.');
      }
      youtubeResult = await uploadJobToYouTube(jobId);
    }

    return NextResponse.json({
      success: true,
      jobId,
      totalScenes: audioResult.totalScenes,
      outputPath: renderResult?.outputPath ?? null,
      youtubeVideoId: youtubeResult?.videoId ?? null,
      youtubeUrl: youtubeResult?.youtubeUrl ?? null,
      privacyStatus: youtubeResult?.privacyStatus ?? null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Approve & Generate Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
