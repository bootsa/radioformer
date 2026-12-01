import type { DatabaseSync } from 'node:sqlite';
import { editList, isInside, type Feed, movedFolderPath, normalizeFolder, normalizeStation, Station, type LibraryReader, type ListField, NewStation } from '@radioformer/core';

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
  /** The user this radio belongs to (their favourites show on it), or null. */
  userId: number | null;
}

export interface RadioSettings {
  host: string;
  pin: string;
}

export interface LogoRow {
  id: number;
  data: Buffer;
}

export interface PodcastRow {
  id: number;
  feedUrl: string;
  title: string;
  description: string;
  imageUrl: string;
  lastFetched: string;
  lastError: string;
  episodes: number;
}
export interface EpisodeRow {
  id: number;
  podcastId: number;
  guid: string;
  title: string;
  published: number;
  url: string;
  mime: string;
  duration: number;
  description: string;
}
interface EpisodeDbRow { id: number; podcast_id: number; guid: string; title: string; published: number; url: string; mime: string; duration: number; description: string }
const episodeRow = (r: EpisodeDbRow): EpisodeRow => ({ id: r.id, podcastId: r.podcast_id, guid: r.guid, title: r.title, published: r.published, url: r.url, mime: r.mime, duration: r.duration, description: r.description });

export interface UserRow {
  id: number;
  name: string;
  createdAt: string;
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

  // ---- users and favourites ----
  createUser(name: string, tokenHash: string): UserRow | null {
    try {
      const r = this.#db.prepare('INSERT INTO user (name, token_hash) VALUES (?, ?)').run(name, tokenHash);
      return this.getUser(Number(r.lastInsertRowid));
    } catch {
      return null; // the name is taken
    }
  }

  getUser(id: number): UserRow | null {
    const r = this.#db.prepare('SELECT id, name, created_at FROM user WHERE id = ?').get(id) as unknown as { id: number; name: string; created_at: string } | undefined;
    return r ? { id: r.id, name: r.name, createdAt: r.created_at } : null;
  }

  listUsers(): UserRow[] {
    const rows = this.#db.prepare('SELECT id, name, created_at FROM user ORDER BY name COLLATE NOCASE').all() as unknown as { id: number; name: string; created_at: string }[];
    return rows.map((r) => ({ id: r.id, name: r.name, createdAt: r.created_at }));
  }

  userByTokenHash(hash: string): UserRow | null {
    const r = this.#db.prepare('SELECT id FROM user WHERE token_hash = ?').get(hash) as unknown as { id: number } | undefined;
    return r ? this.getUser(r.id) : null;
  }

  /** The stored hash of a user's token (used to sign their session cookie, so a new token ends old sessions). */
  userTokenHash(id: number): string | null {
    const r = this.#db.prepare('SELECT token_hash FROM user WHERE id = ?').get(id) as unknown as { token_hash: string } | undefined;
    return r?.token_hash ?? null;
  }

  setUserToken(id: number, tokenHash: string): boolean {
    return this.#db.prepare('UPDATE user SET token_hash = ? WHERE id = ?').run(tokenHash, id).changes > 0;
  }

  deleteUser(id: number): boolean {
    return this.#db.prepare('DELETE FROM user WHERE id = ?').run(id).changes > 0;
  }

  favouriteIds(userId: number): number[] {
    return (this.#db.prepare('SELECT station_id FROM favourite WHERE user_id = ? ORDER BY added_at, station_id').all(userId) as unknown as { station_id: number }[]).map((r) => r.station_id);
  }

  setFavourite(userId: number, stationId: number, on: boolean): boolean {
    if (!on) return this.#db.prepare('DELETE FROM favourite WHERE user_id = ? AND station_id = ?').run(userId, stationId).changes > 0;
    return this.#db.prepare('INSERT OR IGNORE INTO favourite (user_id, station_id) SELECT ?, id FROM station WHERE id = ?').run(userId, stationId).changes > 0;
  }

  setRadioUser(radioId: number, userId: number | null): boolean {
    return this.#db.prepare('UPDATE radio SET user_id = ? WHERE id = ?').run(userId, radioId).changes > 0;
  }

  radioUser(radioId: number): number | null {
    return (this.#db.prepare('SELECT user_id FROM radio WHERE id = ?').get(radioId) as unknown as { user_id: number | null } | undefined)?.user_id ?? null;
  }

  /** The favourites of the user a radio is assigned to (empty when the radio has no user). */
  favouritesForRadio(mac: string): Station[] {
    const row = this.#db.prepare('SELECT user_id FROM radio WHERE mac = ?').get(mac) as unknown as { user_id: number | null } | undefined;
    if (!row?.user_id) return [];
    const ids = new Set(this.favouriteIds(row.user_id));
    return this.listStations().filter((s) => ids.has(s.id));
  }

  // ---- podcasts ----
  addPodcast(feedUrl: string, feed: { title: string; description: string; imageUrl: string }): PodcastRow {
    this.#db
      .prepare('INSERT INTO podcast (feed_url, title, description, image_url, last_fetched) VALUES (?, ?, ?, ?, datetime(\'now\')) ON CONFLICT(feed_url) DO NOTHING')
      .run(feedUrl, feed.title, feed.description, feed.imageUrl);
    return this.#podcastBy('feed_url', feedUrl)!;
  }

  #podcastBy(col: 'id' | 'feed_url', value: number | string): PodcastRow | null {
    const r = this.#db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM podcast_episode e WHERE e.podcast_id = p.id) AS episodes FROM podcast p WHERE p.${col} = ?`).get(value) as unknown as
      | { id: number; feed_url: string; title: string; description: string; image_url: string; last_fetched: string; last_error: string; episodes: number }
      | undefined;
    return r ? { id: r.id, feedUrl: r.feed_url, title: r.title, description: r.description, imageUrl: r.image_url, lastFetched: r.last_fetched, lastError: r.last_error, episodes: r.episodes } : null;
  }

  getPodcast(id: number): PodcastRow | null {
    return this.#podcastBy('id', id);
  }

  listPodcasts(): PodcastRow[] {
    const ids = this.#db.prepare('SELECT id FROM podcast ORDER BY title COLLATE NOCASE').all() as unknown as { id: number }[];
    return ids.map((r) => this.#podcastBy('id', r.id)!);
  }

  deletePodcast(id: number): boolean {
    return this.#db.prepare('DELETE FROM podcast WHERE id = ?').run(id).changes > 0;
  }

  /** Stores what a feed fetch found: the details of the podcast and its episodes (new ones are added, known ones updated). Keeps the newest `keep` episodes. */
  saveFeed(id: number, feed: Feed, keep = 100): void {
    this.#db.prepare("UPDATE podcast SET title = ?, description = ?, image_url = ?, last_fetched = datetime('now'), last_error = '' WHERE id = ?").run(feed.title, feed.description, feed.imageUrl, id);
    const up = this.#db.prepare(
      `INSERT INTO podcast_episode (podcast_id, guid, title, published, url, mime, duration, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(podcast_id, guid) DO UPDATE SET title = excluded.title, published = excluded.published, url = excluded.url, mime = excluded.mime, duration = excluded.duration, description = excluded.description`,
    );
    for (const e of feed.episodes.slice(0, keep)) up.run(id, e.guid, e.title, e.published, e.url, e.mime, e.duration, e.description);
    this.#db
      .prepare('DELETE FROM podcast_episode WHERE podcast_id = ? AND id NOT IN (SELECT id FROM podcast_episode WHERE podcast_id = ? ORDER BY published DESC, id DESC LIMIT ?)')
      .run(id, id, keep);
  }

  podcastFailed(id: number, error: string): void {
    this.#db.prepare("UPDATE podcast SET last_fetched = datetime('now'), last_error = ? WHERE id = ?").run(error.slice(0, 300), id);
  }

  listEpisodes(podcastId: number, limit = 100): EpisodeRow[] {
    const rows = this.#db.prepare('SELECT * FROM podcast_episode WHERE podcast_id = ? ORDER BY published DESC, id DESC LIMIT ?').all(podcastId, limit) as unknown as EpisodeDbRow[];
    return rows.map(episodeRow);
  }

  getEpisode(id: number): EpisodeRow | null {
    const r = this.#db.prepare('SELECT * FROM podcast_episode WHERE id = ?').get(id) as unknown as EpisodeDbRow | undefined;
    return r ? episodeRow(r) : null;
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
      id: number; mac: string; label: string; first_seen: string; last_seen: string; last_ip: string; host: string; user_id: number | null;
    }[];
    return rows.map((r) => ({ id: r.id, mac: r.mac, label: r.label, firstSeen: r.first_seen, lastSeen: r.last_seen, lastIp: r.last_ip, host: r.host, userId: r.user_id }));
  }

  getRadio(id: number): (RadioRow & { pin: string }) | null {
    const r = this.#db.prepare('SELECT * FROM radio WHERE id = ?').get(id) as unknown as
      | { id: number; mac: string; label: string; first_seen: string; last_seen: string; last_ip: string; host: string; pin: string; user_id: number | null }
      | undefined;
    return r ? { id: r.id, mac: r.mac, label: r.label, firstSeen: r.first_seen, lastSeen: r.last_seen, lastIp: r.last_ip, host: r.host, pin: r.pin, userId: r.user_id } : null;
  }

  updateRadio(id: number, label: string, settings: RadioSettings): boolean {
    return this.#db.prepare('UPDATE radio SET label = ?, host = ?, pin = ? WHERE id = ?').run(label, settings.host, settings.pin, id).changes > 0;
  }
}
