import { NextResponse } from 'next/server';
import { detectAndSaveTransits } from '@/lib/astrology';
import { generateScriptOnlyForJob } from '@/lib/scriptAndAudio';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    // Default: Today vs Yesterday
    const today = new Date();
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    const targetDate = searchParams.get('date') || today.toISOString().split('T')[0];
    const compareDate = searchParams.get('compare') || yesterday.toISOString().split('T')[0];
    const autoScript = searchParams.get('autoScript') !== 'false';

    const result = await detectAndSaveTransits(targetDate, compareDate);

    const generatedTranscripts: Array<{
      jobId: number;
      planet: string;
      status: string;
      error?: string;
    }> = [];

    if (autoScript && result.detectedChanges.length > 0) {
      for (const change of result.detectedChanges) {
        try {
          await generateScriptOnlyForJob(change.jobId);
          generatedTranscripts.push({
            jobId: change.jobId,
            planet: change.planet,
            status: 'SCRIPT_DONE',
          });
        } catch (err) {
          generatedTranscripts.push({
            jobId: change.jobId,
            planet: change.planet,
            status: 'PENDING',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    return NextResponse.json({
      success: true,
      ...result,
      generatedTranscripts,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('Astro Check Error:', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}