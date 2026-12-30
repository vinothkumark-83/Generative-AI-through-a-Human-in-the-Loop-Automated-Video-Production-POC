import pool from './db';
import type { RowDataPacket } from 'mysql2';

let schemaReadyPromise: Promise<void> | null = null;

interface ColumnRow extends RowDataPacket {
  COLUMN_NAME: string;
}

const VIDEO_JOBS_COLUMNS: Array<{ name: string; definition: string }> = [
  { name: 'target_rasi', definition: 'VARCHAR(100) NULL' },
  { name: 'script_approved', definition: 'BOOLEAN NOT NULL DEFAULT FALSE' },
  { name: 'approved_at', definition: 'DATETIME NULL' },
  { name: 'youtube_description', definition: 'TEXT NULL' },
  { name: 'youtube_tags', definition: 'VARCHAR(500) NULL' },
  {
    name: 'youtube_privacy',
    definition: "ENUM('private', 'unlisted', 'public') NOT NULL DEFAULT 'private'",
  },
  { name: 'youtube_publish_at', definition: 'DATETIME NULL' },
  { name: 'youtube_video_id', definition: 'VARCHAR(64) NULL' },
  { name: 'youtube_url', definition: 'VARCHAR(255) NULL' },
  { name: 'published_at', definition: 'DATETIME NULL' },
];

async function runEnsureSchema(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      provider VARCHAR(50) PRIMARY KEY,
      refresh_token TEXT NOT NULL,
      access_token TEXT NULL,
      expiry_date BIGINT NULL,
      channel_title VARCHAR(255) NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  const [existingCols] = await pool.query<ColumnRow[]>(
    `SELECT COLUMN_NAME
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'video_jobs'`
  );

  const existingSet = new Set(existingCols.map((c) => c.COLUMN_NAME));
  for (const col of VIDEO_JOBS_COLUMNS) {
    if (!existingSet.has(col.name)) {
      await pool.query(`ALTER TABLE video_jobs ADD COLUMN ${col.name} ${col.definition}`);
    }
  }
}

/**
 * Ensures required YouTube and astrologer-approval columns/tables exist.
 * Runs at most once per server process.
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReadyPromise) {
    schemaReadyPromise = runEnsureSchema().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}
