import { buildGroupTree, countryName, EPISODE_ID_BASE, facets, folderParent, languageName, normalizeFolder, topFolder, type GroupNode, type LibraryReader, type Station } from '@radioformer/core';
import { renderList, xmlText, type Item } from './xml.ts';

export { renderList, xmlText } from './xml.ts';

/** What the radio protocol needs to know about podcasts. */
export interface PodcastReader {
  listPodcasts(): { id: number; title: string; episodes: number }[];
  getPodcast(id: number): { id: number; title: string; imageUrl: string } | null;
  listEpisodes(podcastId: number, limit?: number): { id: number; podcastId: number; title: string; published: number; duration: number; description: string; mime: string }[];
  getEpisode(id: number): { id: number; podcastId: number; title: string; published: number; duration: number; description: string; mime: string } | null;
}

export interface XmlContext {
  library: LibraryReader;
  /** The favourites of the user the radio with this device id belongs to. */
  favourites?(mac: string): Station[];
  /** Podcasts, when there are any: shown as a "Podcasts" folder. */
  podcasts?: PodcastReader;
  /** Absolute URL for a path on this server, as the radio reaches it (`http://host:port/...`). */
  url(path: string): string;
  /** Where the radio should fetch the audio of a station (direct upstream or our proxy). */
  streamUrl(station: Station): string;
  /** Logo URL for a station, or empty. */
  logoUrl(station: Station): string;
  /** Called with the radio's `mac` on every request that carries one. */
  radioSeen?(mac: string): void;
  /** Developer mode: the screen above the folders is shown, with "Radio stations" and the dev folders next to each other. */
  dev?: boolean;
  /** Top-level folders that exist for development only (shown only in developer mode, and never inside "Radio stations"). */
  devFolders?: string[];
}

export interface XmlResponse {
  status: number;
  contentType: string;
  body: string;
}

/** The radios stop working with lists longer than this, so longer lists are paged. */
export const MAX_ITEMS = 200;
const TOKEN = '<EncryptedToken>3a3f5ac48a1dab4e</EncryptedToken>';
const LOGIN_PATH = /^\/setupapp\/[A-Za-z0-9_-]+\/asp\/BrowseXML\/loginXML\.asp/;

const ok = (body: string): XmlResponse => ({ status: 200, contentType: 'text/plain;charset=UTF-8', body });

function stationItem(ctx: XmlContext, s: Station, detail: boolean): Item {
  const base: Item = { ItemType: 'Station', StationId: s.directoryId || s.id, StationName: xmlText(s.name) };
  if (!detail) return base;
  return {
    ...base,
    StationUrl: xmlText(ctx.streamUrl(s), 2000),
    StationDesc: xmlText(s.description),
    Logo: xmlText(ctx.logoUrl(s), 2000),
    StationFormat: 'Radio',
    StationLocation: 'Earth',
    StationBandWidth: 32,
    StationMime: 'MP3',
    Relia: 5,
  };
}

type EpisodeLike = NonNullable<ReturnType<PodcastReader['getEpisode']>>;
/** An episode looks like a station to the radio: its id is a long one (see EPISODE_ID_BASE) and its address is our own episode proxy. */
function episodeItem(ctx: XmlContext, e: EpisodeLike, detail: boolean): Item {
  const base: Item = { ItemType: 'Station', StationId: EPISODE_ID_BASE + e.id, StationName: xmlText(e.title) };
  if (!detail) return base;
  const when = e.published ? new Date(e.published).toISOString().slice(0, 10) : '';
  const mins = e.duration ? `${Math.round(e.duration / 60)} min` : '';
  return {
    ...base,
    StationUrl: xmlText(ctx.url(`/e/${e.id}`), 2000),
    StationDesc: xmlText([when, mins, e.description].filter(Boolean).join(' - ')),
    Logo: xmlText(ctx.url('/media/default.png'), 2000),
    StationFormat: 'Podcast',
    StationLocation: 'Earth',
    StationBandWidth: 64,
    StationMime: /mp4|aac|m4a/i.test(e.mime) ? 'AAC' : 'MP3',
    Relia: 5,
  };
}

const dir = (ctx: XmlContext, title: string, path: string): Item => ({
  ItemType: 'Dir',
  Title: xmlText(title),
  UrlDir: xmlText(ctx.url(path), 2000),
  UrlDirBackUp: xmlText(ctx.url(path), 2000),
});

const previous = (ctx: XmlContext, path: string): Item => ({
  ItemType: 'Previous',
  UrlPrevious: xmlText(ctx.url(path), 2000),
  UrlPreviousBackUp: xmlText(ctx.url(path), 2000),
});

function paged(items: Item[], q: URLSearchParams): { shown: Item[]; total: number } {
  const start = Math.max(1, Number(q.get('startItems')) || 1);
  const end = Math.min(Number(q.get('endItems')) || start + MAX_ITEMS - 1, start + MAX_ITEMS - 1);
  return { shown: items.slice(start - 1, end), total: items.length };
}

/**
 * Handles the requests of older Frontier Silicon radios (XML API). Returns null for paths that are not part
 * of that protocol, so the caller can fall through to other routes.
 */
export function handleXml(path: string, query: URLSearchParams, ctx: XmlContext): XmlResponse | null {
  const mac = query.get('mac');
  if (mac) ctx.radioSeen?.(mac);

  // The radio logs in first, without a mac, and expects a fixed token back.
  if (LOGIN_PATH.test(path) && !mac) return ok(TOKEN);

  const devParam = query.get('dev');
  const dev = devParam === null ? ctx.dev === true : devParam !== 'false' && devParam !== '0';
  const devFolders = ctx.devFolders ?? [];
  const isDevGroup = (g: string) => devFolders.includes(topFolder(normalizeFolder(g)));
  const isDevStation = (s: Station) => s.groups.some(isDevGroup);
  const everything = ctx.library.listStations();
  /** The stations everyone sees; the ones in a dev group are kept apart. */
  const normal = everything.filter((s) => !isDevStation(s));
  const devOnly = everything.filter(isDevStation);
  /** The top of the groups you built: in developer mode it is "Radio stations"; otherwise it is the first screen. */
  const treeTop = dev ? '/list?tid=1' : '/?go=initial';
  const listUrl = (cat: string) => (cat === '' ? treeTop : `/list?tid=1&cat=${encodeURIComponent(cat)}`);

  /** Finds the group `path` in a tree built from groups. */
  const nodeFor = (root: GroupNode, path: string): GroupNode | null => {
    let at: GroupNode | null = root;
    let sofar = '';
    for (const part of path.split('/').filter(Boolean)) {
      sofar = sofar ? `${sofar}/${part}` : part;
      at = at?.children.find((c) => c.value === sofar) ?? null;
    }
    return at;
  };

  /** One level of a group tree: its sub-groups, then its stations. `urlOf` makes the address of a sub-group, `back` leads out (or null). */
  const groupLevel = (stations: Station[], cat: string, urlOf: (path: string) => string, back: string | null): XmlResponse => {
    const node = nodeFor(buildGroupTree(stations, ['group']), cat);
    const dirs = (node?.children ?? []).map((c) => dir(ctx, c.label, urlOf(c.value ?? '')));
    const own = (node?.stations ?? []).map((s) => stationItem(ctx, s, false));
    const withBrowse = cat === '' && urlOf === listUrl && normal.length > 0 ? [dir(ctx, 'Browse', browseUrl('index'))] : [];
    const withPodcasts = cat === '' && urlOf === listUrl && (ctx.podcasts?.listPodcasts().length ?? 0) > 0 ? [dir(ctx, 'Podcasts', podcastUrl('list'))] : [];
    const withFavourites = cat === '' && urlOf === listUrl && favourites.length > 0 ? [dir(ctx, 'Favourites', '/list?tid=1&fav=1')] : [];
    const { shown, total } = paged([...withFavourites, ...withBrowse, ...withPodcasts, ...dirs, ...own], query);
    return ok(renderList([...(back ? [previous(ctx, back)] : []), ...shown], total));
  };

  const favourites = mac ? ctx.favourites?.(mac) ?? [] : [];
  const podcastUrl = (which: string) => `/list?tid=1&pod=${which}`;
  if (path === '/list' && query.get('fav')) {
    const { shown, total } = paged(favourites.map((s) => stationItem(ctx, s, false)), query);
    return ok(renderList([previous(ctx, treeTop), ...shown], total));
  }
  if (path === '/list' && query.get('pod') && ctx.podcasts) {
    const which = query.get('pod')!;
    if (which === 'list') {
      const { shown, total } = paged(ctx.podcasts.listPodcasts().map((p) => dir(ctx, p.title, podcastUrl(String(p.id)))), query);
      return ok(renderList([previous(ctx, treeTop), ...shown], total));
    }
    const id = /^\d{1,9}$/.test(which) ? Number(which) : NaN;
    const podcast = Number.isFinite(id) ? ctx.podcasts.getPodcast(id) : null;
    const episodes = podcast ? ctx.podcasts.listEpisodes(podcast.id, MAX_ITEMS) : [];
    const { shown, total } = paged(episodes.map((e) => episodeItem(ctx, { ...e }, false)), query);
    return ok(renderList([previous(ctx, podcastUrl('list')), ...shown], total));
  }

  /** "Browse": the stations by language, country, tag or location, and inside each, your groups. */
  const BROWSE = [
    ['language', 'By language'],
    ['country', 'By country'],
    ['tag', 'By tag'],
    ['location', 'By location'],
  ] as const;
  function browseUrl(by: string, value?: string, cat?: string, all?: boolean): string {
    return `/list?tid=1&browse=${by}${value === undefined ? '' : `&value=${encodeURIComponent(value)}`}${cat ? `&cat=${encodeURIComponent(cat)}` : ''}${all ? '&all=1' : ''}`;
  }
  /** Tags are paths: each level lists its sub-tags and its own stations, with "All …" for everything below it. */
  const browseTags = (stations: Station[], value: string): XmlResponse => {
    const root = buildGroupTree(stations, ['tag']);
    const node = value === '' ? root : nodeFor(root, value);
    if (!node) return ok(renderList([previous(ctx, browseUrl('tag'))]));
    const back = value === '' ? browseUrl('index') : browseUrl('tag', folderParent(value) || undefined);
    if (query.get('all') === '1') {
      const everyone = stations.filter((s) => s.tags.some((t) => t === value || t.startsWith(`${value}/`)));
      const { shown, total } = paged(everyone.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })).map((s) => stationItem(ctx, s, false)), query);
      return ok(renderList([previous(ctx, browseUrl('tag', value)), ...shown], total));
    }
    const dirs = node.children.map((c) => dir(ctx, `${c.label} (${c.total})`, browseUrl('tag', c.value)));
    const own = value === '' ? [] : node.stations.map((s) => stationItem(ctx, s, false));
    const all = value !== '' && node.children.length > 0 ? [dir(ctx, `All ${node.label} (${node.total})`, browseUrl('tag', value, undefined, true))] : [];
    const { shown, total } = paged([...all, ...dirs, ...own], query);
    return ok(renderList([previous(ctx, back), ...shown], total));
  };
  const browse = (by: string, value: string | null, cat: string): XmlResponse => {
    const stations = dev ? everything : normal;
    if (by === 'index') return ok(renderList([previous(ctx, treeTop), ...BROWSE.map(([k, title]) => dir(ctx, title, browseUrl(k)))]));
    const kind = BROWSE.find(([k]) => k === by);
    if (!kind) return ok(renderList([previous(ctx, treeTop)]));
    if (kind[0] === 'tag') return browseTags(stations, normalizeFolder(value ?? ''));
    if (value === null) {
      const f = facets(stations);
      const values: [string, number][] = { language: f.languages, country: f.countries, tag: f.tags, location: f.locations }[kind[0]];
      const name = (v: string) => (kind[0] === 'language' ? languageName(v) : kind[0] === 'country' ? countryName(v) : v);
      const dirs = values.map(([v, n]) => ({ v, title: `${name(v)} (${n})` })).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
      const { shown, total } = paged(dirs.map((d) => dir(ctx, d.title, browseUrl(by, d.v))), query);
      return ok(renderList([previous(ctx, browseUrl('index')), ...shown], total));
    }
    const has = (s: Station): boolean => (kind[0] === 'country' ? s.countries : kind[0] === 'language' ? s.languages : s.locations).includes(value);
    const inside = stations.filter(has);
    return groupLevel(inside, cat, (p) => browseUrl(by, value, p), cat === '' ? browseUrl(by) : browseUrl(by, value, folderParent(cat)));
  };
  if (path === '/list' && query.get('browse')) return browse(query.get('browse')!, query.get('value'), normalizeFolder(query.get('cat') ?? ''));

  const searchType = query.get('sSearchtype');
  const search = query.get('Search');
  if ((searchType === '3' || searchType === '5') && search) {
    const id = /^\d{1,9}$/.test(search) ? Number(search) : NaN;
    if (Number.isFinite(id) && id >= EPISODE_ID_BASE) {
      const episode = ctx.podcasts?.getEpisode(id - EPISODE_ID_BASE) ?? null;
      if (!episode) return ok(renderList([previous(ctx, '/?go=initial'), dir(ctx, 'No item found for this ID!', '/?go=initial')]));
      return ok(renderList([previous(ctx, podcastUrl(String(episode.podcastId))), episodeItem(ctx, episode, true)]));
    }
    // long ids are those of the original directory; short ones are our own
    const station = /^\d{10,19}$/.test(search) ? ctx.library.getStationByDirectoryId(search) : Number.isFinite(id) ? ctx.library.getStation(id) : null;
    if (!station) return ok(renderList([previous(ctx, '/?go=initial'), dir(ctx, 'No item found for this ID!', '/?go=initial')]));
    const at = normalizeFolder(station.groups[0] ?? '');
    return ok(renderList([previous(ctx, listUrl(at)), stationItem(ctx, station, true)]));
  }

  if (path === '/list') {
    const cat = normalizeFolder(query.get('cat') ?? '');
    const urlOf = listUrl;
    if (cat !== '' && isDevGroup(cat)) {
      // a development group: its own tree, one level up leads back to the first screen
      return groupLevel(devOnly, cat, urlOf, folderParent(cat) === '' ? '/?go=initial' : listUrl(folderParent(cat)));
    }
    return groupLevel(normal, cat, urlOf, cat === '' ? (dev ? '/?go=initial' : null) : listUrl(folderParent(cat)));
  }

  // First screen, shown for the first request after login and whenever nothing else matches.
  const rootPath = path === '' || path === '/' || path === '/index';
  if (LOGIN_PATH.test(path) || (rootPath && (mac || query.get('go') === 'initial'))) {
    if (!dev) return groupLevel(normal, '', listUrl, null);
    const tops = [...new Set(devOnly.flatMap((s) => s.groups.filter(isDevGroup).map((g) => topFolder(normalizeFolder(g)))))].sort();
    return ok(renderList([dir(ctx, 'Radio stations', '/list?tid=1'), ...tops.map((f) => dir(ctx, f, listUrl(f)))]));
  }
  return null;
}
