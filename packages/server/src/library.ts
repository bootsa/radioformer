import type { DatabaseSync } from 'node:sqlite';
import { editList, isInside, movedFolderPath, normalizeFolder, normalizeStation, Station, type LibraryReader, type ListField, NewStation } from '@radioformer/core';

export { NewStation };

interface Row {
  id: number;
  name: string;
  stream_url: string;
  logo_id: number | null;
  description: string;
  countries: string;
  languages: string;
  locations: string;
  tags: string;
  transformer: string;
  proxy_mode: string;
  station_groups: string;
  metadata_source: string;
  title_template: string;
  directory_id: string;
}

const toStation = (r: Row): Station =>
  Station.parse({
    id: r.id,
    name: r.name,
    streamUrl: r.stream_url,
    logoId: r.logo_id,
    description: r.description,
    countries: JSON.parse(r.countries) as string[],
    languages: JSON.parse(r.languages) as string[],
    locations: JSON.parse(r.locations) as string[],
    tags: JSON.parse(r.tags) as string[],
    transformer: r.transformer,
    proxyMode: r.proxy_mode,
    groups: JSON.parse(r.station_groups) as string[],
    metadataSource: r.metadata_source,
    titleTemplate: r.title_template,
    directoryId: r.directory_id,
  });

/** The column that holds each list. */
const COLUMN: Record<ListField, string> = { countries: 'countries', languages: 'languages', locations: 'locations', tags: 'tags', groups: 'station_groups' };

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

  listStations(): Station[] {
    return (this.#db.prepare('SELECT * FROM station ORDER BY name COLLATE NOCASE').all() as unknown as Row[]).map(toStation);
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

  createStation(input: NewStation): Station {
    const s = normalizeStation(input);
    const res = this.#db
      .prepare(
        `INSERT INTO station (name, stream_url, logo_id, description, countries, languages, locations, tags, transformer, proxy_mode, station_groups, metadata_source, title_template, directory_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(s.name, s.streamUrl, s.logoId, s.description, JSON.stringify(s.countries), JSON.stringify(s.languages), JSON.stringify(s.locations), JSON.stringify(s.tags), s.transformer, s.proxyMode, JSON.stringify(s.groups), s.metadataSource, s.titleTemplate, s.directoryId);
    return this.getStation(Number(res.lastInsertRowid))!;
  }

  updateStation(id: number, input: NewStation): Station | null {
    const s = normalizeStation(input);
    const res = this.#db
      .prepare(
        `UPDATE station SET name=?, stream_url=?, logo_id=?, description=?, countries=?, languages=?, locations=?, tags=?, transformer=?, proxy_mode=?, station_groups=?, metadata_source=?, title_template=?, directory_id=? WHERE id=?`,
      )
      .run(s.name, s.streamUrl, s.logoId, s.description, JSON.stringify(s.countries), JSON.stringify(s.languages), JSON.stringify(s.locations), JSON.stringify(s.tags), s.transformer, s.proxyMode, JSON.stringify(s.groups), s.metadataSource, s.titleTemplate, s.directoryId, id);
    return res.changes > 0 ? this.getStation(id) : null;
  }

  /** Adds and removes values of one list on several stations (or replaces the list with `set`); returns how many stations changed. */
  editStations(ids: number[], field: ListField, edit: { add?: string[] | undefined; remove?: string[] | undefined; set?: string[] | undefined }): number {
    const write = this.#db.prepare(`UPDATE station SET ${COLUMN[field]} = ? WHERE id = ?`);
    let changed = 0;
    for (const id of ids) {
      const s = this.getStation(id);
      if (!s) continue;
      const before = s[field];
      const after = normalizeStation({ ...s, [field]: editList(before, edit) })[field];
      if (JSON.stringify(before) !== JSON.stringify(after)) {
        write.run(JSON.stringify(after), id);
        changed++;
      }
    }
    return changed;
  }

  /** Rewrites the groups of every station with `fn` (a group is dropped when it maps to nothing); returns how many stations changed. */
  #mapGroups(fn: (path: string) => string): number {
    const write = this.#db.prepare('UPDATE station SET station_groups = ? WHERE id = ?');
    let changed = 0;
    for (const s of this.listStations()) {
      const after = normalizeStation({ ...s, groups: s.groups.map(fn) }).groups;
      if (JSON.stringify(after) !== JSON.stringify(s.groups)) {
        write.run(JSON.stringify(after), s.id);
        changed++;
      }
    }
    return changed;
  }

  /** Moves or renames a group: it and every group below it get the new path. */
  renameGroup(from: string, to: string): number {
    const source = normalizeFolder(from);
    if (!source) return 0;
    const target = normalizeFolder(to);
    return this.#mapGroups((g) => (isInside(g, source) ? movedFolderPath(g, source, target) : g));
  }

  /** Deletes a group without deleting the stations: they leave it, and groups below it move up into its parent. */
  dissolveGroup(path: string): number {
    const group = normalizeFolder(path);
    if (!group) return 0;
    const parent = group.includes('/') ? group.slice(0, group.lastIndexOf('/')) : '';
    return this.#mapGroups((g) => (isInside(g, group) ? normalizeFolder(parent + g.slice(group.length)) : g));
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
