import { Readable } from 'node:stream';

/** What matters of an HLS playlist for playing a live audio stream. */
export interface HlsPlaylist {
  mediaSequence: number;
  targetDuration: number;
  endList: boolean;
  /** Segment addresses, oldest first. */
  segments: string[];
  /** Addresses of other playlists, when this is a master playlist. */
  variants: string[];
}

export function parseHlsPlaylist(text: string, base: string): HlsPlaylist {
  const pl: HlsPlaylist = { mediaSequence: 0, targetDuration: 6, endList: false, segments: [], variants: [] };
  let nextIsVariant = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) pl.mediaSequence = Number(line.slice(22)) || 0;
    else if (line.startsWith('#EXT-X-TARGETDURATION:')) pl.targetDuration = Number(line.slice(22)) || 6;
    else if (line.startsWith('#EXT-X-ENDLIST')) pl.endList = true;
    else if (line.startsWith('#EXT-X-STREAM-INF')) nextIsVariant = true;
    else if (!line.startsWith('#')) {
      try {
        const uri = new URL(line, base).toString();
        (nextIsVariant ? pl.variants : pl.segments).push(uri);
      } catch {
        /* not an address */
      }
      nextIsVariant = false;
    }
  }
  return pl;
}

const PACKET = 188;

/**
 * Takes the AAC audio out of an MPEG transport stream segment. HLS audio carries AAC with ADTS headers, so once the
 * transport and PES wrappers are removed the bytes are an ordinary AAC stream that any radio can play.
 */
export function demuxTsAudio(ts: Buffer): Buffer {
  const out: Buffer[] = [];
  let pmtPid = -1;
  let audioPid = -1;
  for (let o = 0; o + PACKET <= ts.length; o += PACKET) {
    if (ts[o] !== 0x47) continue;
    const pusi = (ts[o + 1]! & 0x40) !== 0;
    const pid = ((ts[o + 1]! & 0x1f) << 8) | ts[o + 2]!;
    const afc = (ts[o + 3]! >> 4) & 3;
    let p = o + 4;
    if (afc & 2) p += 1 + ts[p]!;
    if (!(afc & 1) || p >= o + PACKET) continue;
    const end = o + PACKET;
    if (pid === 0 && pmtPid < 0 && pusi) {
      p += 1 + ts[p]!; // pointer field
      const len = ((ts[p + 1]! & 0x0f) << 8) | ts[p + 2]!;
      for (let q = p + 8; q + 4 <= p + 3 + len - 4; q += 4) {
        if (((ts[q]! << 8) | ts[q + 1]!) !== 0) {
          pmtPid = ((ts[q + 2]! & 0x1f) << 8) | ts[q + 3]!;
          break;
        }
      }
    } else if (pid === pmtPid && audioPid < 0 && pusi) {
      p += 1 + ts[p]!;
      const len = ((ts[p + 1]! & 0x0f) << 8) | ts[p + 2]!;
      const infoLen = ((ts[p + 10]! & 0x0f) << 8) | ts[p + 11]!;
      let q = p + 12 + infoLen;
      const stop = Math.min(p + 3 + len - 4, end);
      while (q + 5 <= stop) {
        const type = ts[q]!;
        const es = ((ts[q + 1]! & 0x1f) << 8) | ts[q + 2]!;
        if (type === 0x0f) {
          audioPid = es;
          break;
        }
        q += 5 + (((ts[q + 3]! & 0x0f) << 8) | ts[q + 4]!);
      }
    } else if (pid === audioPid) {
      if (pusi && ts[p] === 0 && ts[p + 1] === 0 && ts[p + 2] === 1) p += 9 + ts[p + 8]!; // PES header
      out.push(ts.subarray(p, end));
    }
  }
  return Buffer.concat(out);
}

export interface HlsOptions {
  fetchImpl?: typeof fetch;
  /** How many segments behind the live edge to start (more means a longer wait but a fuller buffer). */
  startSegments?: number;
  /** Poll interval override (tests). */
  pollMs?: number;
  signal?: AbortSignal;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms).unref());

/** A live HLS audio stream read as one continuous AAC (ADTS) stream. */
export class HlsAudio extends Readable {
  readonly #url: string;
  readonly #opts: HlsOptions;
  readonly #ac = new AbortController();
  #started = false;

  constructor(url: string, opts: HlsOptions = {}) {
    super({ highWaterMark: 256 * 1024 });
    this.#url = url;
    this.#opts = opts;
    opts.signal?.addEventListener('abort', () => this.destroy(), { once: true });
  }

  override _read(): void {
    if (this.#started) return;
    this.#started = true;
    this.#loop().catch((err: unknown) => this.destroy(err instanceof Error ? err : new Error(String(err))));
  }

  override _destroy(err: Error | null, cb: (e?: Error | null) => void): void {
    this.#ac.abort();
    cb(err);
  }

  async #get(url: string): Promise<Response> {
    const res = await (this.#opts.fetchImpl ?? fetch)(url, { signal: AbortSignal.any([this.#ac.signal, AbortSignal.timeout(15_000)]), headers: { 'User-Agent': 'radioformer/0' } });
    if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
    return res;
  }

  async #loop(): Promise<void> {
    const host = new URL(this.#url).host;
    let playlistUrl = this.#url;
    let next = -1;
    let failures = 0;
    while (!this.destroyed) {
      try {
        const pl = parseHlsPlaylist(await (await this.#get(playlistUrl)).text(), playlistUrl);
        if (pl.variants.length > 0) {
          playlistUrl = pl.variants[0]!;
          continue;
        }
        if (next < pl.mediaSequence || next > pl.mediaSequence + pl.segments.length) {
          next = Math.max(pl.mediaSequence, pl.mediaSequence + pl.segments.length - (this.#opts.startSegments ?? 3));
        }
        for (let i = next - pl.mediaSequence; i < pl.segments.length && !this.destroyed; i++) {
          const seg = pl.segments[i]!;
          if (new URL(seg).host !== host) throw new Error('segment on another host');
          while (this.readableLength > this.readableHighWaterMark && !this.destroyed) await sleep(200);
          this.push(demuxTsAudio(Buffer.from(await (await this.#get(seg)).arrayBuffer())));
          next = pl.mediaSequence + i + 1;
        }
        failures = 0;
        if (pl.endList) return void this.push(null);
        await sleep(this.#opts.pollMs ?? Math.max(1000, pl.targetDuration * 400));
      } catch (err) {
        if (this.destroyed) return;
        if (++failures >= 5) throw err;
        next = -1; // we may have fallen behind: rejoin at the live edge
        await sleep(this.#opts.pollMs ?? 1500);
      }
    }
  }
}

export const isHlsUrl = (url: string): boolean => {
  try {
    return /\.m3u8$/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
};
