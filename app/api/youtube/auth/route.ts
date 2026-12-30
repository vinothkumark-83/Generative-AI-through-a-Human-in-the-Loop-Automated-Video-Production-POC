import { NextResponse } from 'next/server';
import { getYouTubeAuthUrl } from '@/lib/youtube';

export async function GET(request: Request) {
  try {
    const url = getYouTubeAuthUrl();
    const { searchParams } = new URL(request.url);
    if (searchParams.get('format') === 'json') {
      return NextResponse.json({ success: true, url });
    }
    return NextResponse.redirect(url);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
