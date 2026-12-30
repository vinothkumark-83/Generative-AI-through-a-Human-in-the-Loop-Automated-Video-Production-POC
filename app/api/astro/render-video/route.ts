import { NextResponse } from 'next/server';
import { renderVideoForJob } from '@/lib/videoRenderer';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as { jobId?: number };
    const { searchParams } = new URL(request.url);
    const jobId = Number(body.jobId ?? searchParams.get('jobId'));

    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Valid jobId is required' },
        { status: 400 }
      );
    }

    const result = await renderVideoForJob(jobId);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Render Video Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
