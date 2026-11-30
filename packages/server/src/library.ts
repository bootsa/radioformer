import type { DatabaseSync } from 'node:sqlite';
import { isInside, movedFolderPath, normalizeFolder, Station, type LibraryReader } from '@radioformer/core';

interface Row {
  id: number;
  name: string;
  stream_url: string;
  logo_id: number | null;
  description: string;
  country: string;
  language: string;
  tags: string;
  transformer: string;
  proxy_mode: string;
  collection: string;
  metadata_source: string;
  title_template: string;
  directory_id: string;
  location: string;
}

const toStation = (r: Row): Station =>
  Station.parse({
    id: r.id,
    name: r.name,
    streamUrl: r.stream_url,
    logoId: r.logo_id,
    description: r.description,
    country: r.country,
    language: r.language,
    tags: JSON.parse(r.tags) as string[],
    transformer: r.transformer,
    proxyMode: r.proxy_mode,
    collection: r.collection,
    metadataSource: r.metadata_source,
    titleTemplate: r.title_template,
    directoryId: r.directory_id,
    location: r.location,
  });

export type NewStation = Omit<Station, 'id'>;
export const NewStation = Station.omit({ id: true });

export interface RadioRow {
  id: number;
  mac: string;
  label: string;
  firstSeen: string;
  lastSeen: string;
  lastIp: string;
  /** Address of the radio's control interface (empty until set). */
  host: string;
}

export interface RadioSettings {
  host: string;
  pin: string;
}

export interface LogoRow {
  id: number;
  data: Buffer;
}

/** The station library and the list of radios, stored in SQLite. */
export class SqliteLibrary implements LibraryReader {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  listStations(collection?: string): Station[] {
    const rows = (
      collection === undefined
        ? this.#db.prepare('SELECT * FROM station ORDER BY name COLLATE NOCASE')
        : this.#db.prepare('SELECT * FROM station WHERE collection = ? ORDER BY name COLLATE NOCASE')
    ).all(...(collection === undefined ? [] : [collection])) as unknown as Row[];
    return rows.map(toStation);
  }

  getStation(id: number): Station | null {
    const row = this.#db.prepare('SELECT * FROM station WHERE id = ?').get(id) as unknown as Row | undefined;
    return row ? toStation(row) : null;
  }

  getStationByDirectoryId(directoryId: string): Station | null {
    if (!directoryId) return null;
    const row = this.#db.prepare('SELECT * FROM station WHERE directory_id = ?').get(directoryId) as unknown as Row | undefined;
    return row ? toStation(row) : null;
  }

  listCollections(): string[] {
    const rows = this.#db
      .prepare("SELECT DISTINCT collection FROM station WHERE collection <> '' ORDER BY collection COLLATE NOCASE")
      .all() as unknown as { collection: string }[];
    return rows.map((r) => r.collection);
  }

  createStation(s: NewStation): Station {
    const res = this.#db
      .prepare(
        `INSERT INTO station (name, stream_url, logo_id, description, country, language, tags, transformer, proxy_mode, collection, metadata_source, title_template, directory_id, location)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(s.name, s.streamUrl, s.logoId, s.description, s.country, s.language, JSON.stringify(s.tags), s.transformer, s.proxyMode, normalizeFolder(s.collection), s.metadataSource, s.titleTemplate, s.directoryId, s.location);
    return this.getStation(Number(res.lastInsertRowid))!;
  }

  updateStation(id: number, s: NewStation): Station | null {
    const res = this.#db
      .prepare(
        `UPDATE station SET name=?, stream_url=?, logo_id=?, description=?, country=?, language=?, tags=?, transformer=?, proxy_mode=?, collection=?, metadata_source=?, title_template=?, directory_id=?, location=? WHERE id=?`,
      )
      .run(s.name, s.streamUrl, s.logoId, s.description, s.country, s.language, JSON.stringify(s.tags), s.transformer, s.proxyMode, normalizeFolder(s.collection), s.metadataSource, s.titleTemplate, s.directoryId, s.location, id);
    return res.changes > 0 ? this.getStation(id) : null;
  }

  /** Puts the stations in a folder (empty for none); returns how many were changed. */
  setCollection(ids: number[], folder: string): number {
    const target = normalizeFolder(folder);
    const set = this.#db.prepare('UPDATE station SET collection = ? WHERE id = ?');
    let changed = 0;
    for (const id of ids) changed += Number(set.run(target, id).changes);
    return changed;
  }

  /** Moves or renames a folder: every station in it, or in a folder below it, gets the new path. Returns how many stations changed. */
  moveFolder(from: string, to: string): number {
    const source = normalizeFolder(from);
    if (!source) return 0;
    const rows = this.#db.prepare('SELECT id, collection FROM station').all() as unknown as { id: number; collection: string }[];
    const set = this.#db.prepare('UPDATE station SET collection = ? WHERE id = ?');
    let changed = 0;
    for (const r of rows) {
      if (!isInside(r.collection, source)) continue;
      changed += Number(set.run(movedFolderPath(r.collection, source, normalizeFolder(to)), r.id).changes);
    }
    return changed;
  }

  /** Deletes a folder without deleting what is in it: its stations and sub-folders move up into the folder's parent. Returns how many stations changed. */
  dissolveFolder(path: string): number {
    const folder = normalizeFolder(path);
    if (!folder) return 0;
    const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
    const rows = this.#db.prepare('SELECT id, collection FROM station').all() as unknown as { id: number; collection: string }[];
    const set = this.#db.prepare('UPDATE station SET collection = ? WHERE id = ?');
    let changed = 0;
    for (const r of rows) {
      if (!isInside(r.collection, folder)) continue;
      changed += Number(set.run(normalizeFolder(parent + r.collection.slice(folder.length)), r.id).changes);
    }
    return changed;
  }

  getSetting(key: string): string | null {
    const row = this.#db.prepare('SELECT value FROM setting WHERE key = ?').get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setSetting(key: string, value: string): void {
    this.#db.prepare('INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
  }

  deleteStation(id: number): boolean {
    return this.#db.prepare('DELETE FROM station WHERE id = ?').run(id).changes > 0;
  }

  /** Stores a logo (deduplicated by hash) and returns its id. */
  saveLogo(sha256: string, width: number, height: number, data: Buffer, origin: string): number {
    const existing = this.#db.prepare('SELECT id FROM logo WHERE sha256 = ?').get(sha256) as { id: number } | undefined;
    if (existing) return existing.id;
    return Number(this.#db.prepare('INSERT INTO logo (sha256, width, height, data, origin) VALUES (?, ?, ?, ?, ?)').run(sha256, width, height, data, origin).lastInsertRowid);
  }

  getLogo(id: number): Buffer | null {
    const row = this.#db.prepare('SELECT data FROM logo WHERE id = ?').get(id) as { data: Uint8Array } | undefined;
    return row ? Buffer.from(row.data) : null;
  }

  setStationLogo(stationId: number, logoId: number | null): boolean {
    return this.#db.prepare('UPDATE station SET logo_id = ? WHERE id = ?').run(logoId, stationId).changes > 0;
  }

  /** Records a sighting of a radio; creates the row on first contact. */
  touchRadio(mac: string, ip: string): void {
    this.#db
      .prepare(
        `INSERT INTO radio (mac, last_ip) VALUES (?, ?)
         ON CONFLICT(mac) DO UPDATE SET last_seen = datetime('now'), last_ip = excluded.last_ip`,
      )
      .run(mac, ip);
  }

  listRadios(): RadioRow[] {
    const rows = this.#db.prepare('SELECT * FROM radio ORDER BY last_seen DESC').all() as unknown as {
      id: number; mac: string; label: string; first_seen: string; last_seen: string; last_ip: string; host: string;
    }[];
    return rows.map((r) => ({ id: r.id, mac: r.mac, label: r.label, firstSeen: r.first_seen, lastSeen: r.last_seen, lastIp: r.last_ip, host: r.host }));
  }

  getRadio(id: number): (RadioRow & { pin: string }) | null {
    const r = this.#db.prepare('SELECT * FROM radio WHERE id = ?').get(id) as unknown as
      | { id: number; mac: string; label: string; first_seen: string; last_seen: string; last_ip: string; host: string; pin: string }
      | undefined;
    return r ? { id: r.id, mac: r.mac, label: r.label, firstSeen: r.first_seen, lastSeen: r.last_seen, lastIp: r.last_ip, host: r.host, pin: r.pin } : null;
  }

  updateRadio(id: number, label: string, settings: RadioSettings): boolean {
    return this.#db.prepare('UPDATE radio SET label = ?, host = ?, pin = ? WHERE id = ?').run(label, settings.host, settings.pin, id).changes > 0;
  }
}
