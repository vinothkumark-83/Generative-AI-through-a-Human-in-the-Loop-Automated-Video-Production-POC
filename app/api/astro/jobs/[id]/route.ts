import { NextResponse } from 'next/server';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { ensureSchema } from '@/lib/schema';

interface JobDetailRow extends RowDataPacket {
  id: number;
  transit_id: number | null;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  title: string | null;
  status: string;
  output_path: string | null;
  created_at: string;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  transit_date: string | null;
  change_type: string | null;
}

interface SceneRow extends RowDataPacket {
  id: number;
  job_id: number;
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
  audio_path: string | null;
  duration_seconds: number | null;
  created_at: string;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await ensureSchema();
    const { id } = await context.params;
    const jobId = Number(id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid job ID' }, { status: 400 });
    }

    const [jobs] = await pool.query<JobDetailRow[]>(
      `SELECT j.*, t.planet_name, t.from_rasi, t.to_rasi, t.transit_date, t.change_type
       FROM video_jobs j
       LEFT JOIN planetary_transits t ON j.transit_id = t.id
       WHERE j.id = ?
       LIMIT 1`,
      [jobId]
    );

    if (!jobs.length) {
      return NextResponse.json({ success: false, error: 'Job not found' }, { status: 404 });
    }

    const [scenes] = await pool.query<SceneRow[]>(
      `SELECT id, job_id, scene_number, rasi_name, tamil_script, audio_path, duration_seconds, created_at
       FROM video_scenes
       WHERE job_id = ?
       ORDER BY scene_number ASC`,
      [jobId]
    );

    return NextResponse.json({
      success: true,
      job: jobs[0],
      scenes,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Fetch Job Detail Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const jobId = Number(id);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json({ success: false, error: 'Invalid job ID' }, { status: 400 });
    }

    const body = (await request.json()) as {
      sceneId?: number;
      tamil_script?: string;
      title?: string;
      youtube_description?: string;
      youtube_tags?: string;
      youtube_privacy?: 'private' | 'unlisted' | 'public';
      youtube_publish_at?: string | null;
    };

    if (body.sceneId && typeof body.tamil_script === 'string') {
      const cleaned = body.tamil_script.replace(/[*#]/g, '').trim();
      const [result] = await pool.query<ResultSetHeader>(
        `UPDATE video_scenes SET tamil_script = ? WHERE id = ? AND job_id = ?`,
        [cleaned, body.sceneId, jobId]
      );
      if (result.affectedRows === 0) {
        return NextResponse.json({ success: false, error: 'Scene not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true, tamil_script: cleaned });
    }

    const updates: string[] = [];
    const values: Array<string | null> = [];

    if (typeof body.title === 'string') {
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
      values.push(body.youtube_publish_at ? body.youtube_publish_at.replace('T', ' ').slice(0, 19) : null);
    }

    if (updates.length > 0) {
      values.push(String(jobId));
      await pool.query<ResultSetHeader>(
        `UPDATE video_jobs SET ${updates.join(', ')} WHERE id = ?`,
        values
      );
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'Nothing to update' }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Update Job/Scene Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
