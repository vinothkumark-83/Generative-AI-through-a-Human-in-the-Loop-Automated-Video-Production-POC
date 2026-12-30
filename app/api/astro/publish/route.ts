import { NextResponse } from 'next/server';
import { uploadJobToYouTube } from '@/lib/youtube';

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      jobId?: number;
      privacy?: 'private' | 'unlisted' | 'public';
      publishAt?: string | null;
    };

    const jobId = Number(body.jobId);
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return NextResponse.json(
        { success: false, error: 'Valid jobId is required' },
        { status: 400 }
      );
    }

    const result = await uploadJobToYouTube(jobId, {
      privacy: body.privacy,
      publishAt: body.publishAt,
    });

    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('YouTube Publish Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
