import { NextResponse } from 'next/server';
import { handleYouTubeCallback } from '@/lib/youtube';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const oauthError = searchParams.get('error');

  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/?youtube=error&message=${encodeURIComponent(oauthError)}`
    );
  }

  if (!code) {
    return NextResponse.redirect(
      `${origin}/?youtube=error&message=${encodeURIComponent('Missing authorization code')}`
    );
  }

  try {
    await handleYouTubeCallback(code);
    return NextResponse.redirect(`${origin}/?youtube=connected`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('YouTube OAuth Callback Error:', error);
    return NextResponse.redirect(
      `${origin}/?youtube=error&message=${encodeURIComponent(message)}`
    );
  }
}
