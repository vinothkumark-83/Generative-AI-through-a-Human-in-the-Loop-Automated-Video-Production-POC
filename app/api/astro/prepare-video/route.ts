import { NextResponse } from 'next/server';
import pool from '@/lib/db';
import {
  generateAudioOnlyForJob,
  generateScriptAndAudioForJob,
  generateScriptOnlyForJob,
} from '@/lib/scriptAndAudio';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    let jobId = Number(searchParams.get('jobId'));
    const mode = searchParams.get('mode'); // 'script' | 'audio' | null (both)

    if (!jobId) {
      const [rows]: any = await pool.query(
        `SELECT id FROM video_jobs WHERE status = 'PENDING' ORDER BY id DESC LIMIT 1`
      );
      if (!rows.length) {
        return NextResponse.json({ success: false, message: 'No PENDING jobs found' });
      }
      jobId = rows[0].id;
    }

    if (mode === 'script') {
      const result = await generateScriptOnlyForJob(jobId);
      return NextResponse.json(result);
    }
    if (mode === 'audio') {
      const result = await generateAudioOnlyForJob(jobId);
      return NextResponse.json(result);
    }

    const result = await generateScriptAndAudioForJob(jobId);
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('Prepare Video Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || JSON.stringify(error) || String(error),
      },
      { status: 500 }
    );
  }
}