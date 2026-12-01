import { parseFeed, parseOpml, type Feed } from '@radioformer/core';
import type { PodcastRow, SqliteLibrary } from './library.ts';
import { assertPublicUpstream } from './net-guard.ts';

const MAX_FEED_BYTES = 5 * 1024 * 1024;
const REFRESH_MS = 30 * 60_000;

/** Fetches text from a public address, following up to 4 redirects and checking every address on the way. */
export async function fetchPublicText(url: string, allowPrivate: boolean, maxBytes = MAX_FEED_BYTES): Promise<string> {
  let at = url;
  for (let hop = 0; hop < 5; hop++) {
    await assertPublicUpstream(at, allowPrivate);
    const res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*', 'User-Agent': 'Radioformer' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      at = new URL(res.headers.get('location')!, at).toString();
      continue;
    }
    if (!res.ok) throw new Error(`the address answered ${res.status}`);
    const text = await res.text();
    if (text.length > maxBytes) throw new Error('the file is too large');
    return text;
  }
  throw new Error('too many redirects');
}

/** Keeps the podcast feeds up to date: fetches a feed when it is added, and all of them every 30 minutes while the server runs. */
export class PodcastService {
  readonly #library: SqliteLibrary;
  readonly #fetchText: (url: string) => Promise<string>;
  #timer: NodeJS.Timeout | null = null;

  constructor(library: SqliteLibrary, fetchText: (url: string) => Promise<string>) {
    this.#library = library;
    this.#fetchText = fetchText;
  }

  start(): void {
    if (this.#timer) return;
    this.#timer = setInterval(() => void this.refreshAll(), REFRESH_MS);
    this.#timer.unref();
    setTimeout(() => void this.refreshAll(), 15_000).unref();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  async #load(url: string): Promise<Feed> {
    const feed = parseFeed(await this.#fetchText(url));
    if (feed.episodes.length === 0) throw new Error('no episodes with audio found: is this a podcast feed?');
    return feed;
  }

  /** Adds a podcast by the address of its feed. Throws a message fit for the user. */
  async add(feedUrl: string): Promise<PodcastRow> {
    const feed = await this.#load(feedUrl);
    const row = this.#library.addPodcast(feedUrl, feed);
    this.#library.saveFeed(row.id, feed);
    return this.#library.getPodcast(row.id)!;
  }

  /** Adds every subscription of an OPML file; returns what was added and what failed. */
  async importOpml(opml: string): Promise<{ added: string[]; failed: { feedUrl: string; error: string }[] }> {
    const added: string[] = [];
    const failed: { feedUrl: string; error: string }[] = [];
    const feeds = parseOpml(opml).slice(0, 300);
    for (const f of feeds) {
      try {
        added.push((await this.add(f.feedUrl)).title);
      } catch (err) {
        failed.push({ feedUrl: f.feedUrl, error: (err as Error).message });
      }
    }
    return { added, failed };
  }

  async refresh(id: number): Promise<void> {
    const p = this.#library.getPodcast(id);
    if (!p) return;
    try {
      this.#library.saveFeed(id, await this.#load(p.feedUrl));
    } catch (err) {
      this.#library.podcastFailed(id, (err as Error).message);
    }
  }

  async refreshAll(): Promise<void> {
    for (const p of this.#library.listPodcasts()) await this.refresh(p.id);
  }
}
