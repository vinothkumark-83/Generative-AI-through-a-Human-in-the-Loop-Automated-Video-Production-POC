import { NextResponse } from 'next/server';
import { detectAndSaveTransits } from '@/lib/astrology';
import { generateScriptOnlyForJob } from '@/lib/scriptAndAudio';

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;

  const authHeader = request.headers.get('authorization');
  if (authHeader === `Bearer ${secret}`) return true;

  const { searchParams } = new URL(request.url);
  return searchParams.get('secret') === secret;
}

async function runDailyTransitPipeline() {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);

  const targetDate = today.toISOString().split('T')[0];
  const compareDate = yesterday.toISOString().split('T')[0];

  const transitResult = await detectAndSaveTransits(targetDate, compareDate);
  const transcripts: Array<{ jobId: number; planet: string; status: string; error?: string }> = [];

  for (const change of transitResult.detectedChanges) {
    try {
      await generateScriptOnlyForJob(change.jobId);
      transcripts.push({ jobId: change.jobId, planet: change.planet, status: 'SCRIPT_DONE' });
    } catch (err) {
      transcripts.push({
        jobId: change.jobId,
        planet: change.planet,
        status: 'PENDING',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    success: true,
    dateChecked: targetDate,
    detectedCount: transitResult.detectedChanges.length,
    transcripts,
  };
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const result = await runDailyTransitPipeline();
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Daily Transit Cron Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return GET(request);
}
