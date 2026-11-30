import type { NowPlaying, NowPlayingTrack } from '@radioformer/core';
import { trim } from './radiofrance.ts';

interface Segment {
  segment_type?: string;
  titles?: { primary?: string | null; secondary?: string | null };
  image_url?: string | null;
  offset?: { start?: number; end?: number; now_playing?: boolean };
}

/** The picture address has a `{recipe}` placeholder for the size. */
const cover = (url: string | null | undefined): string => (url && /^https:\/\//.test(url) ? url.replace('{recipe}', '400x400') : '');

function toTrack(s: Segment, nowSec: number, art: boolean): NowPlayingTrack {
  const primary = trim(s.titles?.primary);
  const secondary = trim(s.titles?.secondary);
  const length = Math.max(0, (s.offset?.end ?? 0) - (s.offset?.start ?? 0));
  return {
    // the BBC gives artist first and track second; a segment with only one line is shown as it is
    title: secondary || primary,
    artist: secondary ? primary : '',
    album: '',
    year: null,
    label: '',
    cover: art ? cover(s.image_url) : '',
    // the feed's times are relative to the programme, so these are estimates from the moment we looked
    start: s.offset?.now_playing ? nowSec : nowSec - length,
    end: s.offset?.now_playing ? nowSec + length : nowSec,
  };
}

interface Broadcast {
  start?: string;
  end?: string;
  titles?: { primary?: string | null; secondary?: string | null };
}

/** The programme on air now, from the BBC's "broadcasts/poll" feed (a list of shows with their times). */
export function parseBbcBroadcasts(data: unknown, nowSec: number): { title: string; start: number; end: number } | null {
  for (const b of ((data as { data?: Broadcast[] } | null)?.data ?? []) as Broadcast[]) {
    const start = Date.parse(b?.start ?? '') / 1000;
    const end = Date.parse(b?.end ?? '') / 1000;
    if (!(start <= nowSec && nowSec < end)) continue;
    const title = trim(b.titles?.primary);
    if (title) return { title, start, end };
  }
  return null;
}

/** Turns an answer of the BBC's "segments/latest" feed (the one behind the "now playing" panel on bbc.co.uk/sounds) into what a radio should show. */
export function parseBbcSegments(data: unknown, nowSec: number, broadcasts: unknown = null): NowPlaying {
  const items = (((data as { data?: Segment[] } | null)?.data ?? []) as Segment[]).filter((s) => s?.segment_type === 'music' && trim(s.titles?.primary));
  const current = items.find((s) => s.offset?.now_playing) ?? null;
  // when every track carries the same picture it is the BBC's grey default, not artwork
  const pictures = new Set(items.map((s) => s.image_url ?? ''));
  const art = items.length < 2 || pictures.size > 1;
  const track = current ? toTrack(current, nowSec, art) : null;
  const programme = parseBbcBroadcasts(broadcasts, nowSec);
  return {
    // between tracks (a presenter talking, news) the programme's name is shown
    title: track ? (track.artist ? `${track.artist} - ${track.title}` : track.title) : (programme?.title ?? ''),
    track,
    programme,
    previous: items.filter((s) => !s.offset?.now_playing).slice(0, 5).map((s) => toTrack(s, nowSec, art)),
    next: null,
    fetchedAt: nowSec,
  };
}

const HEADERS = { Accept: 'application/json', 'User-Agent': 'radioformer/0 (+https://github.com/bootsa/radioformer)' };

async function getJson(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000), headers: HEADERS });
  if (!res.ok) throw new Error(`BBC feed answered ${res.status}`);
  const text = await res.text();
  if (text.length > 500_000) throw new Error('BBC feed answer too large');
  return JSON.parse(text);
}

export async function fetchBbc(serviceId: string, fetchImpl: typeof fetch = fetch): Promise<NowPlaying> {
  const id = encodeURIComponent(serviceId);
  const [segments, broadcasts] = await Promise.all([
    getJson(`https://rms.api.bbc.co.uk/v2/services/${id}/segments/latest?experience=domestic&offset=0&limit=6`, fetchImpl),
    getJson(`https://rms.api.bbc.co.uk/v2/broadcasts/poll/${id}`, fetchImpl).catch(() => null), // the show name is a bonus
  ]);
  return parseBbcSegments(segments, Math.floor(Date.now() / 1000), broadcasts);
}
