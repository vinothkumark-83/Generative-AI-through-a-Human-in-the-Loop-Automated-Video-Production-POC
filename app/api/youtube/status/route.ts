import { NextResponse } from 'next/server';
import { getYouTubeConnectionStatus } from '@/lib/youtube';

export async function GET() {
  try {
    const status = await getYouTubeConnectionStatus();
    return NextResponse.json({ success: true, ...status });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
