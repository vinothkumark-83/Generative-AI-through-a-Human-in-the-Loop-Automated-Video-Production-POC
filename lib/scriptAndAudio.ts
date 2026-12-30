import { GoogleGenAI, Type } from '@google/genai';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { getAudioDurationInSeconds } from 'get-audio-duration';
import fs from 'fs';
import path from 'path';
import pool from './db';
import { ensureSchema } from './schema';
import { formatTamilDateAndDay } from './tamilDate';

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

const LONG_SCENES = [
  'அறிமுகம் (Intro)',
  ...RASI_LIST,
  'முடிவுரை (Outro)',
] as const;

const SHORTS_SCENES = ['இன்றைய ராசி பலன் (Shorts)'] as const;

interface JobWithTransitRow extends RowDataPacket {
  id: number;
  transit_id: number | null;
  video_format: 'LONG_15M' | 'SHORTS_1M';
  target_rasi: string | null;
  title: string | null;
  status: string;
  planet_name: string | null;
  from_rasi: string | null;
  to_rasi: string | null;
  transit_date: string | null;
}

interface GeneratedScene {
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
}

interface SavedSceneRow extends RowDataPacket {
  id: number;
  scene_number: number;
  rasi_name: string;
  tamil_script: string;
}

const SCRIPT_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    youtube_description: {
      type: Type.STRING,
      description: 'Concise Tamil + English YouTube video description with relevant hashtags.',
    },
    youtube_tags: {
      type: Type.STRING,
      description: 'Comma-separated YouTube tags (max 10 tags, under 400 characters).',
    },
    scenes: {
      type: Type.ARRAY,
      description: 'Ordered list of narration scenes matching the requested count.',
      items: {
        type: Type.OBJECT,
        properties: {
          scene_number: {
            type: Type.INTEGER,
            description: '1-based scene index.',
          },
          rasi_name: {
            type: Type.STRING,
            description: 'Exact scene/Rasi label from the prompt.',
          },
          tamil_script: {
            type: Type.STRING,
            description: 'Pure spoken Tamil script (தமிழ் எழுத்துக்கள் only, no markdown symbols).',
          },
        },
        required: ['scene_number', 'rasi_name', 'tamil_script'],
      },
    },
  },
  required: ['youtube_description', 'youtube_tags', 'scenes'],
};

function buildPrompt(job: JobWithTransitRow, scenesToGenerate: readonly string[]): string {
  const tamilDateDay = formatTamilDateAndDay(job.transit_date || new Date());
  const transitSummary = job.planet_name
    ? `${job.planet_name} moves from ${job.from_rasi ?? 'N/A'} to ${job.to_rasi ?? 'N/A'} on ${job.transit_date ?? 'N/A'} (${tamilDateDay})`
    : `${job.title || 'Tamil Vedic Astrology Rasi Palan'} (${tamilDateDay})`;

  if (job.target_rasi) {
    const wordTarget = job.video_format === 'SHORTS_1M' ? '75-90 words (~45s Shorts)' : '160-190 words (~1-2m video)';
    return `You are a Tamil Vedic Astrologer speaking on YouTube.
Date & Day: ${tamilDateDay}.
Event: ${transitSummary}.
Target Rasi ONLY: ${job.target_rasi}.
Generate exactly 1 scene (scene_number: 1, rasi_name: "${job.target_rasi}").
Rules:
- Start the narration by greeting viewers and clearly stating today's Tamil date and day ("வணக்கம்! இன்று ${tamilDateDay}...").
- Focus EXCLUSIVELY on ${job.target_rasi} (do not mention other Rasis).
- Cover Career (தொழில்), Finance (பணவரவு), Family (குடும்பம்), and 1 simple Parigaram (பரிகாரம்) in ${wordTarget}.
- Pure spoken Tamil script (தமிழ் எழுத்துக்கள் only, NO English words, NO markdown symbols like * or #).
- Return valid JSON matching the schema.`;
  }

  if (job.video_format === 'SHORTS_1M') {
    return `You are a Tamil Vedic Astrologer.
Date & Day: ${tamilDateDay}.
Event: ${transitSummary}.
Generate exactly 1 scene (scene_number: 1, rasi_name: "${scenesToGenerate[0]}").
Rules:
- Start by clearly stating today's Tamil date and day ("வணக்கம்! இன்று ${tamilDateDay}...").
- Write a crisp 45-second YouTube Shorts script in pure spoken Tamil script (தமிழ் எழுத்துக்கள் only, NO English words, NO markdown symbols like * or #).
- Highlight the top 3 lucky Rasis and 1 quick tip (max 85 words).
- Return valid JSON matching the schema.`;
  }

  const sceneList = scenesToGenerate
    .map((name, idx) => `  ${idx + 1}. ${name}`)
    .join('\n');

  return `You are an experienced Tamil Vedic Astrologer speaking on YouTube.
Date & Day: ${tamilDateDay}.
Event: ${transitSummary}.
Generate a complete ${scenesToGenerate.length}-scene Tamil narration script in this exact order:
${sceneList}

Rules:
- Pure spoken Tamil script (தமிழ் எழுத்துக்கள் only, NO English words, NO markdown symbols like * or #).
- Scene 1 (Intro): Welcome viewers, clearly state today's Tamil date and day ("${tamilDateDay}"), and explain ${job.planet_name ?? 'this planetary'} peyarchi impact in ~120 words.
- Scenes 2 to 13 (Mesham to Meenam): For EACH Rasi, cover Career (தொழில்), Finance (பணவரவு), Family (குடும்பம்), and 1 simple Parigaram (பரிகாரம்) in 140-160 words (~1 min speech).
- Scene 14 (Outro): Thank viewers, ask them to comment their Rasi and subscribe in ~60 words.
- Return valid JSON matching the schema with all ${scenesToGenerate.length} scenes numbered 1 through ${scenesToGenerate.length}.`;
}

function cleanupTempDirs(audioDir: string) {
  if (!fs.existsSync(audioDir)) return;
  for (const entry of fs.readdirSync(audioDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name.startsWith('temp_')) {
      fs.rmSync(path.join(audioDir, entry.name), { recursive: true, force: true });
    }
  }
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('high demand')
  );
}

async function generateJsonWithFallback(
  ai: GoogleGenAI,
  contents: string,
  responseSchema: unknown
) {
  const primary = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const candidates = Array.from(new Set([primary, 'gemini-3.5-flash']));

  let lastError: unknown;
  for (let m = 0; m < candidates.length; m++) {
    const model = candidates[m];
    const maxAttempts = m === 0 ? 3 : 2;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await ai.models.generateContent({
          model,
          contents,
          config: {
            responseMimeType: 'application/json',
            responseSchema,
            temperature: 0.7,
          },
        });
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isNotFound = msg.includes('404') || msg.includes('NOT_FOUND');
        if (isNotFound && m < candidates.length - 1) {
          break; // try next candidate
        }
        if (!isTransientGeminiError(err)) {
          throw err;
        }
        if (attempt < maxAttempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
        }
      }
    }
  }
  throw lastError;
}

/**
 * Generates only the Tamil transcript + YouTube metadata via Gemini and leaves
 * the job in SCRIPT_DONE with script_approved = FALSE for astrologer review.
 */
export async function generateScriptOnlyForJob(jobId: number) {
  await ensureSchema();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables.');
  }

  const [jobs] = await pool.query<JobWithTransitRow[]>(
    `SELECT j.*, t.planet_name, t.from_rasi, t.to_rasi, t.transit_date 
     FROM video_jobs j 
     LEFT JOIN planetary_transits t ON j.transit_id = t.id 
     WHERE j.id = ?`,
    [jobId]
  );

  if (!jobs.length) throw new Error('Job not found');
  const job = jobs[0];

  const isShorts = job.video_format === 'SHORTS_1M';
  const scenesToGenerate: readonly string[] = job.target_rasi
    ? [job.target_rasi]
    : isShorts
      ? SHORTS_SCENES
      : LONG_SCENES;

  const ai = new GoogleGenAI({ apiKey });
  const response = await generateJsonWithFallback(
    ai,
    buildPrompt(job, scenesToGenerate),
    SCRIPT_RESPONSE_SCHEMA
  );

  const rawText = response.text;
  if (!rawText) {
    throw new Error(`Gemini returned an empty response for job ${jobId}.`);
  }

  const parsed = JSON.parse(rawText) as {
    youtube_description?: string;
    youtube_tags?: string;
    scenes?: GeneratedScene[];
  };
  const generatedScenes = (parsed.scenes ?? []).sort((a, b) => a.scene_number - b.scene_number);

  if (generatedScenes.length !== scenesToGenerate.length) {
    throw new Error(
      `Expected ${scenesToGenerate.length} scenes from Gemini for job ${jobId}, but received ${generatedScenes.length}.`
    );
  }

  const normalizedScenes = generatedScenes.map((scene, index) => ({
    sceneNumber: index + 1,
    rasiName: scenesToGenerate[index],
    tamilScript: (scene.tamil_script || '').replace(/[*#]/g, '').trim(),
  }));

  const youtubeDescription = (parsed.youtube_description || job.title || '').trim();
  const youtubeTags = (parsed.youtube_tags || 'Tamil Astrology, Rasi Palan, Graha Peyarchi')
    .slice(0, 480)
    .trim();

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query<ResultSetHeader>('DELETE FROM video_scenes WHERE job_id = ?', [jobId]);

    for (const scene of normalizedScenes) {
      await connection.query<ResultSetHeader>(
        `INSERT INTO video_scenes (job_id, scene_number, rasi_name, tamil_script, audio_path, duration_seconds)
         VALUES (?, ?, ?, ?, NULL, NULL)`,
        [jobId, scene.sceneNumber, scene.rasiName, scene.tamilScript]
      );
    }

    await connection.query<ResultSetHeader>(
      `UPDATE video_jobs
       SET status = 'SCRIPT_DONE',
           script_approved = FALSE,
           approved_at = NULL,
           youtube_description = ?,
           youtube_tags = ?
       WHERE id = ?`,
      [youtubeDescription, youtubeTags, jobId]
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
    jobId,
    format: job.video_format,
    totalScenes: normalizedScenes.length,
    status: 'SCRIPT_DONE',
  };
}

/**
 * Synthesizes Edge TTS audio for the saved (and astrologer-verified) scenes of a job.
 */
export async function generateAudioOnlyForJob(jobId: number) {
  await ensureSchema();

  const [jobs] = await pool.query<JobWithTransitRow[]>(
    `SELECT j.*, t.planet_name, t.from_rasi, t.to_rasi, t.transit_date
     FROM video_jobs j
     LEFT JOIN planetary_transits t ON j.transit_id = t.id
     WHERE j.id = ?`,
    [jobId]
  );
  if (!jobs.length) throw new Error('Job not found');
  const job = jobs[0];

  const [savedScenes] = await pool.query<SavedSceneRow[]>(
    `SELECT id, scene_number, rasi_name, tamil_script
     FROM video_scenes
     WHERE job_id = ?
     ORDER BY scene_number ASC`,
    [jobId]
  );

  if (!savedScenes.length) {
    throw new Error(`No scenes found for job ${jobId}. Generate the transcript first.`);
  }

  const audioDir = path.join(process.cwd(), 'public', 'audio', `job_${jobId}`);
  fs.mkdirSync(audioDir, { recursive: true });
  cleanupTempDirs(audioDir);

  const tts = new MsEdgeTTS({});
  await tts.setMetadata(
    'ta-IN-ValluvarNeural',
    OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
  );

  for (const scene of savedScenes) {
    const sceneTempDir = path.join(audioDir, `temp_${scene.scene_number}`);
    fs.mkdirSync(sceneTempDir, { recursive: true });

    const fileName = `scene_${String(scene.scene_number).padStart(2, '0')}.mp3`;
    const fullAudioPath = path.join(audioDir, fileName);
    const publicAudioPath = `/audio/job_${jobId}/${fileName}`;

    try {
      await tts.toFile(sceneTempDir, scene.tamil_script);
      fs.renameSync(path.join(sceneTempDir, 'audio.mp3'), fullAudioPath);
    } finally {
      fs.rmSync(sceneTempDir, { recursive: true, force: true });
    }

    const duration = await getAudioDurationInSeconds(fullAudioPath);

    await pool.query(
      `UPDATE video_scenes
       SET audio_path = ?, duration_seconds = ?
       WHERE id = ?`,
      [publicAudioPath, duration, scene.id]
    );
  }

  await pool.query(`UPDATE video_jobs SET status = 'AUDIO_DONE' WHERE id = ?`, [jobId]);

  return {
    success: true,
    jobId,
    format: job.video_format,
    totalScenes: savedScenes.length,
    status: 'AUDIO_DONE',
  };
}

export async function generateScriptAndAudioForJob(jobId: number) {
  await generateScriptOnlyForJob(jobId);
  return generateAudioOnlyForJob(jobId);
}

const BATCH_12_RASI_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    rasis: {
      type: Type.ARRAY,
      description: 'Exactly 12 items, one for each Rasi from Mesham to Meenam.',
      items: {
        type: Type.OBJECT,
        properties: {
          rasi_name: { type: Type.STRING },
          tamil_script: { type: Type.STRING },
          youtube_description: { type: Type.STRING },
          youtube_tags: { type: Type.STRING },
        },
        required: ['rasi_name', 'tamil_script', 'youtube_description', 'youtube_tags'],
      },
    },
  },
  required: ['rasis'],
};

/**
 * Creates 12 separate video_jobs (one per Rasi) and generates all 12 Tamil
 * transcripts in a single Gemini call, leaving them in SCRIPT_DONE for review.
 */
export async function createAndGenerate12IndividualRasiJobs(
  videoFormat: 'LONG_15M' | 'SHORTS_1M',
  dateStr?: string
) {
  await ensureSchema();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is missing in environment variables.');
  }

  const targetDate = dateStr || new Date().toISOString().split('T')[0];
  const tamilDateDay = formatTamilDateAndDay(targetDate);
  const wordTarget =
    videoFormat === 'SHORTS_1M' ? '75-90 words (~45s Shorts)' : '150-180 words (~1-2m video)';
  const rasiListText = RASI_LIST.map((r, i) => `${i + 1}. ${r}`).join('\n');

  const prompt = `You are an experienced Tamil Vedic Astrologer speaking on YouTube.
Date & Day: ${targetDate} (${tamilDateDay}).
Generate 12 SEPARATE, standalone Tamil Rasi Palan scripts—one for EACH of the 12 Rasis in this exact order:
${rasiListText}

Rules for EACH Rasi item:
- Start the narration by greeting viewers and clearly stating today's Tamil date and day ("வணக்கம்! இன்று ${tamilDateDay}...").
- Focus EXCLUSIVELY on that single Rasi (do not mention other Rasis).
- Cover Career (தொழில்), Finance (பணவரவு), Family (குடும்பம்), and 1 simple Parigaram (பரிகாரம்) in ${wordTarget}.
- Pure spoken Tamil script (தமிழ் எழுத்துக்கள் only, NO English words, NO markdown symbols like * or #).
- Include a concise Tamil+English youtube_description (mentioning ${tamilDateDay}) and comma-separated youtube_tags specific to that Rasi.
- Return valid JSON matching the schema with all 12 items.`;

  const ai = new GoogleGenAI({ apiKey });
  const response = await generateJsonWithFallback(
    ai,
    prompt,
    BATCH_12_RASI_SCHEMA
  );

  const rawText = response.text;
  if (!rawText) {
    throw new Error('Gemini returned an empty response for 12-Rasi generation.');
  }

  const parsed = JSON.parse(rawText) as {
    rasis?: Array<{
      rasi_name: string;
      tamil_script: string;
      youtube_description: string;
      youtube_tags: string;
    }>;
  };
  const items = parsed.rasis ?? [];
  if (items.length !== 12) {
    throw new Error(`Expected 12 Rasi scripts from Gemini, but received ${items.length}.`);
  }

  const createdJobIds: number[] = [];
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (let i = 0; i < 12; i++) {
      const rasiName = RASI_LIST[i];
      const item = items[i];
      const title =
        videoFormat === 'SHORTS_1M'
          ? `${rasiName} - இன்றைய ராசி பலன் Shorts (${tamilDateDay})`
          : `${rasiName} - இன்றைய ராசி பலன் (${tamilDateDay})`;
      const cleanedScript = (item.tamil_script || '').replace(/[*#]/g, '').trim();
      const ytDesc = (item.youtube_description || title).trim();
      const ytTags = (item.youtube_tags || `${rasiName}, Tamil Astrology, Rasi Palan`)
        .slice(0, 480)
        .trim();

      const [jobRes] = await connection.query<ResultSetHeader>(
        `INSERT INTO video_jobs (transit_id, video_format, target_rasi, title, status, script_approved, youtube_description, youtube_tags)
         VALUES (NULL, ?, ?, ?, 'SCRIPT_DONE', FALSE, ?, ?)`,
        [videoFormat, rasiName, title, ytDesc, ytTags]
      );
      const jobId = jobRes.insertId;
      createdJobIds.push(jobId);

      await connection.query<ResultSetHeader>(
        `INSERT INTO video_scenes (job_id, scene_number, rasi_name, tamil_script, audio_path, duration_seconds)
         VALUES (?, 1, ?, ?, NULL, NULL)`,
        [jobId, rasiName, cleanedScript]
      );
    }

    await connection.commit();
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }

  return {
    success: true,
    createdJobIds,
    count: createdJobIds.length,
    videoFormat,
  };
}