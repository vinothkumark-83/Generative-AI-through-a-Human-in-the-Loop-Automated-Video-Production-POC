import { GoogleGenAI, Type } from '@google/genai';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import pool from '@/lib/db';

export const RASI_LIST = [
  'மேஷம் (Mesham)',
  'ரிஷபம் (Rishabam)',
  'மிதுனம் (Mithunam)',
  'கடகம் (Kadagam)',
  'சிம்மம் (Simmam)',
  'கன்னி (Kanni)',
  'துலாம் (Thulam)',
  'விருச்சிகம் (Viruchigam)',
  'தனுசு (Dhanusu)',
  'மகரம் (Magaram)',
  'கும்பம் (Kumbam)',
  'மீனம் (Meenam)',
] as const;

export interface PendingVideoJob extends RowDataPacket {
  id: number;
  transit_id: number | null;
  video_format: string;
  title: string;
  status: string;
  transit_date: string | null;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  change_type: string | null;
}

export interface GeneratedScene {
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
  duration_seconds: number;
}

export interface ScriptGenerationResult {
  success: boolean;
  jobId?: number;
  title?: string;
  scenesCount?: number;
  scenes?: GeneratedScene[];
  message?: string;
}

const SCRIPT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    scenes: {
      type: Type.ARRAY,
      description: 'Exactly 14 scenes: Scene 1 Intro, Scenes 2-13 for the 12 Rasis, Scene 14 Outro.',
      items: {
        type: Type.OBJECT,
        properties: {
          scene_number: {
            type: Type.INTEGER,
            description: 'Scene index from 1 to 14.',
          },
          rasi_name: {
            type: Type.STRING,
            description: 'Intro, the Tamil/English Rasi name (e.g., மேஷம் (Mesham)), or Outro.',
          },
          tamil_script: {
            type: Type.STRING,
            description: 'Natural spoken Tamil narration script for text-to-speech.',
          },
          duration_seconds: {
            type: Type.NUMBER,
            description: 'Estimated spoken narration duration in seconds.',
          },
        },
        required: ['scene_number', 'rasi_name', 'tamil_script', 'duration_seconds'],
      },
    },
  },
  required: ['scenes'],
};

function buildPrompt(job: PendingVideoJob): string {
  const transitDetails = job.planet_name
    ? `Planet: ${job.planet_name}
From Rasi: ${job.from_rasi ?? 'N/A'}
To Rasi: ${job.to_rasi ?? 'N/A'}
Transit Date: ${job.transit_date ?? 'N/A'}
Change Type: ${job.change_type ?? 'N/A'}`
    : 'General Tamil Astrology / Rasi Palan update';

  const isShorts = job.video_format === 'SHORTS_1M';
  const lengthGuidance = isShorts
    ? 'Keep each Rasi scene concise and punchy (around 1-2 sentences, ~4-6 seconds each) so the total video fits a short format.'
    : 'Make each Rasi scene detailed, warm, and informative (around 4-6 sentences, ~45-60 seconds each) suitable for a full-length YouTube astrology video.';

  return `You are an expert Vedic & Tamil astrologer and YouTube scriptwriter.
Generate a complete 14-scene Tamil narration script for the following video job:

Title: ${job.title}
Video Format: ${job.video_format}
${transitDetails}

${lengthGuidance}

STRICT SCENE STRUCTURE (14 scenes total):
- Scene 1 (rasi_name: "Intro"): Engaging Tamil welcome, greeting viewers ("வணக்கம்!"), introducing this planetary transit (${job.title}), its significance, and inviting viewers to watch their Rasi prediction.
- Scenes 2 to 13: One scene for EACH of the 12 Rasis in this exact order:
  2. ${RASI_LIST[0]}
  3. ${RASI_LIST[1]}
  4. ${RASI_LIST[2]}
  5. ${RASI_LIST[3]}
  6. ${RASI_LIST[4]}
  7. ${RASI_LIST[5]}
  8. ${RASI_LIST[6]}
  9. ${RASI_LIST[7]}
  10. ${RASI_LIST[8]}
  11. ${RASI_LIST[9]}
  12. ${RASI_LIST[10]}
  13. ${RASI_LIST[11]}
  For EVERY Rasi scene (2 through 13), clearly cover all 4 aspects in natural spoken Tamil:
  1) தொழில் / உத்தியோகம் (Career)
  2) பணம் / பொருளாதாரம் (Finance)
  3) குடும்பம் / உறவுகள் (Family)
  4) பரிகாரம் (Parigaram / Remedy)
- Scene 14 (rasi_name: "Outro"): Warm Tamil closing blessing, encouraging viewers to like, share, and subscribe for daily/monthly Rasi Palan updates.

Writing rules:
- Write pure, natural, fluent Tamil script ready for Text-to-Speech (TTS) narration.
- Avoid markdown symbols (*, #, bullet points) inside tamil_script so TTS reads it cleanly.
- Return valid JSON matching the schema with exactly 14 scenes numbered 1 through 14.`;
}

async function fetchPendingJob(jobId?: number): Promise<PendingVideoJob | null> {
  const query = jobId
    ? `SELECT vj.id, vj.transit_id, vj.video_format, vj.title, vj.status,
              pt.transit_date, pt.planet_name, pt.from_rasi, pt.to_rasi, pt.change_type
       FROM video_jobs vj
       LEFT JOIN planetary_transits pt ON vj.transit_id = pt.id
       WHERE vj.id = ? AND vj.status = 'PENDING'
       LIMIT 1`
    : `SELECT vj.id, vj.transit_id, vj.video_format, vj.title, vj.status,
              pt.transit_date, pt.planet_name, pt.from_rasi, pt.to_rasi, pt.change_type
       FROM video_jobs vj
       LEFT JOIN planetary_transits pt ON vj.transit_id = pt.id
       WHERE vj.status = 'PENDING'
       ORDER BY vj.id ASC
       LIMIT 1`;

  const params = jobId ? [jobId] : [];
  const [rows] = await pool.query<PendingVideoJob[]>(query, params);
  return rows[0] ?? null;
}

export async function generateScriptForPendingJob(jobId?: number): Promise<ScriptGenerationResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables.');
  }

  const job = await fetchPendingJob(jobId);
  if (!job) {
    return {
      success: false,
      message: jobId
        ? `Pending job with id ${jobId} was not found.`
        : 'No PENDING jobs found in video_jobs.',
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    contents: buildPrompt(job),
    config: {
      responseMimeType: 'application/json',
      responseSchema: SCRIPT_RESPONSE_SCHEMA,
      temperature: 0.7,
    },
  });

  const rawText = response.text;
  if (!rawText) {
    throw new Error(`Gemini returned an empty response for job ${job.id}.`);
  }

  const parsed = JSON.parse(rawText) as { scenes?: GeneratedScene[] };
  const scenes = (parsed.scenes ?? []).sort((a, b) => a.scene_number - b.scene_number);

  if (scenes.length !== 14) {
    throw new Error(`Expected 14 scenes from Gemini for job ${job.id}, but received ${scenes.length}.`);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    await connection.query<ResultSetHeader>('DELETE FROM video_scenes WHERE job_id = ?', [job.id]);

    for (const scene of scenes) {
      await connection.query<ResultSetHeader>(
        `INSERT INTO video_scenes (job_id, scene_number, rasi_name, tamil_script, audio_path, duration_seconds)
         VALUES (?, ?, ?, ?, NULL, ?)`,
        [
          job.id,
          scene.scene_number,
          scene.rasi_name,
          scene.tamil_script,
          scene.duration_seconds ?? null,
        ]
      );
    }

    await connection.query<ResultSetHeader>(
      `UPDATE video_jobs SET status = 'SCRIPT_DONE' WHERE id = ?`,
      [job.id]
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return {
    success: true,
    jobId: job.id,
    title: job.title,
    scenesCount: scenes.length,
    scenes,
  };
}
