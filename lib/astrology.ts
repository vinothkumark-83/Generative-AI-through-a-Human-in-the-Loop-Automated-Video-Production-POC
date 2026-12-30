import pool from './db';
import { ensureSchema } from './schema';

// English Sign to Tamil Rasi Mapping
const RASI_MAP: Record<string, string> = {
  Aries: 'மேஷம் (Mesham)',
  Taurus: 'ரிஷபம் (Rishabam)',
  Gemini: 'மிதுனம் (Mithunam)',
  Cancer: 'கடகம் (Kadagam)',
  Leo: 'சிம்மம் (Simmam)',
  Virgo: 'கன்னி (Kanni)',
  Libra: 'துலாம் (Thulam)',
  Scorpio: 'விருச்சிகம் (Viruchigam)',
  Sagittarius: 'தனுசு (Dhanusu)',
  Capricorn: 'மகரம் (Magaram)',
  Aquarius: 'கும்பம் (Kumbam)',
  Pisces: 'மீனம் (Meenam)',
};

// Planet speed-ah vachchu video type decide panradhu
function getChangeType(planet: string): 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' {
  if (planet === 'Moon') return 'DAILY';
  if (['Mercury', 'Venus', 'Sun', 'Mars'].includes(planet)) return 'MONTHLY';
  return 'YEARLY'; // Jupiter, Saturn, Rahu, Ketu
}

const VEDIC_PLANETS = [
  'sun',
  'moon',
  'mars',
  'mercury',
  'jupiter',
  'venus',
  'saturn',
  'rahu',
  'ketu',
] as const;

export interface PlanetPosition {
  name: string;
  sign: string;
  nakshatra: string;
  full_degree: number;
  is_retro: boolean;
}

export async function fetchPlanetsForDate(dateStr: string): Promise<PlanetPosition[]> {
  // dateStr format: YYYY-MM-DD (e.g., "2026-12-03")
  // Chennai IST 06:00 AM = 00:30:00Z UTC on the same date
  const url = `https://freehoroscopeapi.com/api/v1/planetary-positions?datetime=${encodeURIComponent(`${dateStr}T00:30:00Z`)}&zodiac=sidereal`;

  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Astrology API failed (${res.status}): ${res.statusText || errText}`);
  }

  const data = await res.json();
  const bodies = data.bodies || {};

  return VEDIC_PLANETS.filter((key) => bodies[key]).map((key) => {
    const body = bodies[key];
    return {
      name: key.charAt(0).toUpperCase() + key.slice(1),
      sign: body.sign,
      nakshatra: body.nakshatra || '',
      full_degree: body.longitude ?? 0,
      is_retro: Boolean(body.retrograde),
    };
  });
}

export async function detectAndSaveTransits(targetDate: string, compareDate: string) {
  await ensureSchema();
  const todayPlanets = await fetchPlanetsForDate(targetDate);
  const yesterdayPlanets = await fetchPlanetsForDate(compareDate);

  const detectedChanges = [];

  for (const todayP of todayPlanets) {
    const planetName = todayP.name;
    const todaySign = todayP.sign;
    const tamilRasi = RASI_MAP[todaySign] || todaySign;

    // 1. Save today's snapshot in MySQL
    await pool.query(
      `INSERT INTO planet_snapshots (snapshot_date, planet_name, rasi_tamil, rasi_english, nakshatra, degree, is_retrograde)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE rasi_tamil = VALUES(rasi_tamil), degree = VALUES(degree)`,
      [targetDate, planetName, tamilRasi, todaySign, todayP.nakshatra || '', todayP.full_degree || 0, todayP.is_retro || false]
    );

    // 2. Compare with previous date
    const prevP = yesterdayPlanets.find((p: any) => p.name === planetName);
    if (prevP && prevP.sign !== todaySign) {
      const fromTamil = RASI_MAP[prevP.sign] || prevP.sign;
      const changeType = getChangeType(planetName);

      // Avoid duplicate transit/job if already recorded for this date & destination Rasi
      const [existingTransits]: any = await pool.query(
        `SELECT id FROM planetary_transits WHERE transit_date = ? AND planet_name = ? AND to_rasi = ? LIMIT 1`,
        [targetDate, planetName, tamilRasi]
      );
      if (existingTransits.length > 0) {
        continue;
      }

      // 3. Save Planet Change (Peyarchi) to MySQL
      const [result]: any = await pool.query(
        `INSERT INTO planetary_transits (transit_date, planet_name, from_rasi, to_rasi, change_type)
         VALUES (?, ?, ?, ?, ?)`,
        [targetDate, planetName, fromTamil, tamilRasi, changeType]
      );

      const transitId = result.insertId;

      // 4. Create Video Job automatically
      // Moon change -> 1 Min Shorts | Major planet change -> 15 Min Detailed Video + Shorts
      const format = changeType === 'DAILY' ? 'SHORTS_1M' : 'LONG_15M';
      const title = `${planetName} பெயர்ச்சி பலன்கள் (${fromTamil} → ${tamilRasi}) - 12 ராசி பலன்கள்`;

      const [jobResult]: any = await pool.query(
        `INSERT INTO video_jobs (transit_id, video_format, title, status) VALUES (?, ?, ?, 'PENDING')`,
        [transitId, format, title]
      );

      detectedChanges.push({
        jobId: jobResult.insertId as number,
        planet: planetName,
        from: fromTamil,
        to: tamilRasi,
        type: changeType,
        videoFormat: format,
      });
    }
  }

  return {
    dateChecked: targetDate,
    allPlanetsToday: todayPlanets.map((p: any) => ({
      planet: p.name,
      rasi: RASI_MAP[p.sign] || p.sign,
      nakshatra: p.nakshatra,
    })),
    detectedChanges,
  };
}