import { NextResponse } from 'next/server';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db';
import { ensureSchema } from '@/lib/schema';
import {
  createAndGenerate12IndividualRasiJobs,
  generateScriptOnlyForJob,
} from '@/lib/scriptAndAudio';

interface JobSummaryRow extends RowDataPacket {
  id: number;
  transit_id: number | null;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  target_rasi: string | null;
  title: string | null;
  status: string;
  output_path: string | null;
  script_approved: number | boolean;
  approved_at: string | null;
  youtube_description: string | null;
  youtube_tags: string | null;
  youtube_privacy: 'private' | 'unlisted' | 'public';
  youtube_publish_at: string | null;
  youtube_video_id: string | null;
  youtube_url: string | null;
  published_at: string | null;
  created_at: string;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  transit_date: string | null;
  change_type: string | null;
  scenes_count: number;
  audio_ready_count: number;
  total_duration_seconds: number | null;
}

export async function GET() {
  try {
    await ensureSchema();
    const [jobs] = await pool.query<JobSummaryRow[]>(
      `SELECT
         j.id,
         j.transit_id,
         j.video_format,
         j.target_rasi,
         j.title,
         j.status,
         j.output_path,
         j.script_approved,
         j.approved_at,
         j.youtube_description,
         j.youtube_tags,
         j.youtube_privacy,
         j.youtube_publish_at,
         j.youtube_video_id,
         j.youtube_url,
         j.published_at,
         j.created_at,
         t.planet_name,
         t.from_rasi,
         t.to_rasi,
         t.transit_date,
         t.change_type,
         COUNT(s.id) AS scenes_count,
         SUM(CASE WHEN s.audio_path IS NOT NULL THEN 1 ELSE 0 END) AS audio_ready_count,
         SUM(s.duration_seconds) AS total_duration_seconds
       FROM video_jobs j
       LEFT JOIN planetary_transits t ON j.transit_id = t.id
       LEFT JOIN video_scenes s ON s.job_id = j.id
       GROUP BY j.id
       ORDER BY j.id DESC
       LIMIT 50`
    );

    return NextResponse.json({
      success: true,
      jobs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Fetch Jobs Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    await ensureSchema();
    const body = (await request.json().catch(() => ({}))) as {
      videoFormat?: 'LONG_15M' | 'SHORTS_1M';
      mode?: 'SINGLE' | 'INDIVIDUAL_12';
      title?: string;
      autoScript?: boolean;
    };

    const videoFormat = body.videoFormat === 'LONG_15M' ? 'LONG_15M' : 'SHORTS_1M';

    if (body.mode === 'INDIVIDUAL_12') {
      const batchResult = await createAndGenerate12IndividualRasiJobs(videoFormat);
      return NextResponse.json({
        success: true,
        mode: 'INDIVIDUAL_12',
        jobId: batchResult.createdJobIds[0],
        createdJobIds: batchResult.createdJobIds,
        count: batchResult.count,
        videoFormat,
        status: 'SCRIPT_DONE',
      });
    }
    const todayStr = new Date().toISOString().split('T')[0];
    const defaultTitle =
      videoFormat === 'SHORTS_1M'
        ? `இன்றைய ராசி பலன் Shorts (${todayStr})`
        : `இன்றைய 12 ராசி பலன்கள் (${todayStr})`;
    const title = (body.title || defaultTitle).trim();

    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO video_jobs (transit_id, video_format, title, status)
       VALUES (NULL, ?, ?, 'PENDING')`,
      [videoFormat, title]
    );

    const jobId = result.insertId;
    let status = 'PENDING';
    if (body.autoScript !== false) {
      await generateScriptOnlyForJob(jobId);
      status = 'SCRIPT_DONE';
    }

    return NextResponse.json({
      success: true,
      jobId,
      videoFormat,
      title,
      status,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Create Job Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
