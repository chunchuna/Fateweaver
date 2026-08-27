import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

let db: Database.Database | null = null;

export function initDb(dbPath: string): void {
  mkdirSync(dirname(dbPath), { recursive: true });
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS rooms (
      code TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
}

export function saveRoomRow(code: string, data: string): void {
  if (!db) return;
  db.prepare(
    `INSERT INTO rooms (code, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
  ).run(code, data, Date.now());
}

export function loadRoomRow(code: string): string | null {
  if (!db) return null;
  const row = db.prepare('SELECT data FROM rooms WHERE code = ?').get(code) as { data: string } | undefined;
  return row ? row.data : null;
}

export function deleteRoomRow(code: string): void {
  if (!db) return;
  db.prepare('DELETE FROM rooms WHERE code = ?').run(code);
}

export function closeDb(): void {
  db?.close();
  db = null;
}
