/**
 * Podcasts: a feed (RSS) with episodes, and OPML files (the list of subscriptions that PinePods, gpodder and most
 * podcast apps export). The parsing is small and forgiving on purpose, so the feeds seen in practice work without an XML library.
 */
export interface FeedEpisode {
  guid: string;
  title: string;
  /** Milliseconds since 1970, 0 when the feed gives no date. */
  published: number;
  /** The audio file. */
  url: string;
  mime: string;
  /** Length in seconds, 0 when unknown. */
  duration: number;
  description: string;
}

export interface Feed {
  title: string;
  description: string;
  imageUrl: string;
  episodes: FeedEpisode[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Text of an element with CDATA unwrapped, entities decoded and tags (in HTML descriptions) removed. */
export function plainText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c: string) => c)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? plainText(m[1] ?? '') : '';
}
function attr(block: string, element: string, name: string): string {
  const m = new RegExp(`<${element}\\s[^>]*?\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(block);
  return plainText(m?.[2] ?? m?.[3] ?? '');
}

/** "1:02:03", "12:03" or "723" as seconds. */
export function parseDuration(text: string): number {
  const parts = text.trim().split(':').map(Number);
  if (parts.length === 0 || parts.length > 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  return Math.round(parts.reduce((total, n) => total * 60 + n, 0));
}

function isHttp(u: string): boolean {
  return /^https?:\/\//i.test(u);
}

export function parseFeed(xml: string): Feed {
  const itemsStart = xml.search(/<item[\s>]/i);
  const head = itemsStart < 0 ? xml : xml.slice(0, itemsStart);
  const imageUrl = [attr(head, 'itunes:image', 'href'), tag(head.replace(/^[\s\S]*?<image[\s>]/i, '<image>'), 'url')].find(isHttp) ?? '';
  const episodes: FeedEpisode[] = [];
  for (const m of xml.matchAll(/<item[\s>]([\s\S]*?)<\/item>/gi)) {
    const block = m[1] ?? '';
    const url = attr(block, 'enclosure', 'url');
    if (!isHttp(url)) continue;
    const date = Date.parse(tag(block, 'pubDate'));
    const title = tag(block, 'title') || 'Episode';
    episodes.push({
      guid: tag(block, 'guid') || url,
      title,
      published: Number.isFinite(date) ? date : 0,
      url,
      mime: attr(block, 'enclosure', 'type') || 'audio/mpeg',
      duration: parseDuration(tag(block, 'itunes:duration')),
      description: (tag(block, 'description') || tag(block, 'itunes:summary')).slice(0, 2000),
    });
  }
  // newest first (feeds are normally in that order already)
  episodes.sort((a, b) => b.published - a.published);
  return { title: tag(head, 'title') || 'Podcast', description: (tag(head, 'description') || tag(head, 'itunes:summary')).slice(0, 2000), imageUrl, episodes };
}

/** The subscriptions of an OPML file: every outline with an xmlUrl. */
export function parseOpml(xml: string): { title: string; feedUrl: string }[] {
  const out: { title: string; feedUrl: string }[] = [];
  for (const m of xml.matchAll(/<outline\b([^>]*)>/gi)) {
    const a = m[1] ?? '';
    const feedUrl = attr(`<outline ${a}>`, 'outline', 'xmlUrl');
    if (!isHttp(feedUrl)) continue;
    out.push({ title: attr(`<outline ${a}>`, 'outline', 'title') || attr(`<outline ${a}>`, 'outline', 'text') || feedUrl, feedUrl });
  }
  return out;
}

/** Episodes get ids from this number up, so they never collide with station ids when the radio asks for an item by id. */
export const EPISODE_ID_BASE = 100_000_000;
