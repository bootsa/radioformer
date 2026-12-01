import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Numbered migrations; the database remembers how many have run (`PRAGMA user_version`). */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE station (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    stream_url TEXT NOT NULL,
    logo_id INTEGER,
    description TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    transformer TEXT NOT NULL DEFAULT 'none',
    proxy_mode TEXT NOT NULL DEFAULT 'auto',
    collection TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- ids start at 1000, like the radio protocol of the old server expects
  INSERT INTO sqlite_sequence (name, seq) VALUES ('station', 999);
  CREATE TABLE radio (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mac TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL DEFAULT '',
    first_seen TEXT NOT NULL DEFAULT (datetime('now')),
    last_seen TEXT NOT NULL DEFAULT (datetime('now')),
    last_ip TEXT NOT NULL DEFAULT ''
  );
  `,
  `
  CREATE TABLE logo (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256 TEXT NOT NULL UNIQUE,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    data BLOB NOT NULL,
    origin TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  `
  ALTER TABLE radio ADD COLUMN host TEXT NOT NULL DEFAULT '';
  ALTER TABLE radio ADD COLUMN pin TEXT NOT NULL DEFAULT '1234';
  `,
  `
  ALTER TABLE station ADD COLUMN metadata_source TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE station ADD COLUMN title_template TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE station ADD COLUMN directory_id TEXT NOT NULL DEFAULT '';
  CREATE UNIQUE INDEX station_directory_id ON station(directory_id) WHERE directory_id <> '';
  `,
  `
  CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  `
  ALTER TABLE station ADD COLUMN location TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE station ADD COLUMN countries TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE station ADD COLUMN languages TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE station ADD COLUMN locations TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE station ADD COLUMN station_groups TEXT NOT NULL DEFAULT '[]';
  UPDATE station SET
    countries = CASE WHEN country <> '' THEN json_array(upper(country)) ELSE '[]' END,
    languages = CASE WHEN language <> '' THEN json_array(lower(language)) ELSE '[]' END,
    locations = CASE WHEN location <> '' THEN json_array(location) ELSE '[]' END,
    station_groups = CASE WHEN collection <> '' THEN json_array(collection) ELSE '[]' END;
  `,
  `
  CREATE TABLE podcast (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feed_url TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    last_fetched TEXT NOT NULL DEFAULT '',
    last_error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE podcast_episode (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    podcast_id INTEGER NOT NULL REFERENCES podcast(id) ON DELETE CASCADE,
    guid TEXT NOT NULL,
    title TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0,
    url TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT 'audio/mpeg',
    duration INTEGER NOT NULL DEFAULT 0,
    description TEXT NOT NULL DEFAULT '',
    UNIQUE (podcast_id, guid)
  );
  CREATE INDEX podcast_episode_podcast ON podcast_episode(podcast_id, published DESC);
  `,
  `
  CREATE TABLE user (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    token_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE favourite (
    user_id INTEGER NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    station_id INTEGER NOT NULL REFERENCES station(id) ON DELETE CASCADE,
    added_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, station_id)
  );
  ALTER TABLE radio ADD COLUMN user_id INTEGER REFERENCES user(id) ON DELETE SET NULL;
  `,
];

export function openDb(file: string): DatabaseSync {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return db;
}
