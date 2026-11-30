import { countryName, facets, folderParent, isInside, languageName, normalizeFolder, topFolder, type LibraryReader, type Station } from '@radioformer/core';
import { renderList, xmlText, type Item } from './xml.ts';

export { renderList, xmlText } from './xml.ts';

export interface XmlContext {
  library: LibraryReader;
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
  const isDevFolder = (c: string) => devFolders.includes(topFolder(c));
  /** The top of the folders you built: in developer mode it is "Radio stations"; otherwise it is the first screen. */
  const treeTop = dev ? '/list?tid=1' : '/?go=initial';
  const listUrl = (cat: string) => (cat === '' ? treeTop : `/list?tid=1&cat=${encodeURIComponent(cat)}`);
  const back = (cat: string) => (cat === '' ? (dev ? '/?go=initial' : null) : isDevFolder(cat) && folderParent(cat) === '' ? '/?go=initial' : listUrl(folderParent(cat)));

  /** "Browse": the stations by language, country, tag or location. Dev folders are left out unless developer mode is on. */
  const BROWSE = [
    ['language', 'By language'],
    ['country', 'By country'],
    ['tag', 'By tag'],
    ['location', 'By location'],
  ] as const;
  const browsable = (): Station[] => ctx.library.listStations().filter((s) => dev || !isDevFolder(normalizeFolder(s.collection)));
  const browseUrl = (by: string, value?: string) => `/list?tid=1&browse=${by}${value === undefined ? '' : `&value=${encodeURIComponent(value)}`}`;
  const browse = (by: string, value: string | null): XmlResponse => {
    if (by === 'index') return ok(renderList([previous(ctx, treeTop), ...BROWSE.map(([k, title]) => dir(ctx, title, browseUrl(k)))]));
    const kind = BROWSE.find(([k]) => k === by);
    if (!kind) return ok(renderList([previous(ctx, treeTop)]));
    const all = browsable();
    if (value === null) {
      const f = facets(all);
      const values: [string, number][] = { language: f.languages, country: f.countries, tag: f.tags, location: f.locations }[kind[0]];
      const name = (v: string) => (kind[0] === 'language' ? languageName(v) : kind[0] === 'country' ? countryName(v) : v);
      const dirs = values.map(([v, n]) => ({ v, title: `${name(v)} (${n})` })).sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
      const { shown, total } = paged(dirs.map((d) => dir(ctx, d.title, browseUrl(by, d.v))), query);
      return ok(renderList([previous(ctx, browseUrl('index')), ...shown], total));
    }
    const match = (s: Station) => (kind[0] === 'tag' ? s.tags.includes(value) : s[kind[0]] === value);
    const { shown, total } = paged(all.filter(match).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true })).map((s) => stationItem(ctx, s, false)), query);
    return ok(renderList([previous(ctx, browseUrl(by)), ...shown], total));
  };
  if (path === '/list' && query.get('browse')) return browse(query.get('browse')!, query.get('value'));

  const searchType = query.get('sSearchtype');
  const search = query.get('Search');
  if ((searchType === '3' || searchType === '5') && search) {
    const id = /^\d{1,9}$/.test(search) ? Number(search) : NaN;
    // long ids are those of the original directory; short ones are our own
    const station = /^\d{10,19}$/.test(search) ? ctx.library.getStationByDirectoryId(search) : Number.isFinite(id) ? ctx.library.getStation(id) : null;
    if (!station) return ok(renderList([previous(ctx, '/?go=initial'), dir(ctx, 'No item found for this ID!', '/?go=initial')]));
    const at = normalizeFolder(station.collection);
    return ok(renderList([previous(ctx, listUrl(at)), stationItem(ctx, station, true)]));
  }

  /** What is directly inside a folder: its sub-folders, then its stations. */
  const level = (cat: string, withBack: boolean): XmlResponse => {
    const children = new Set<string>();
    for (const raw of ctx.library.listCollections()) {
      const c = normalizeFolder(raw);
      if (!c || c === cat || !isInside(c, cat)) continue;
      if (!isDevFolder(cat) && isDevFolder(c)) continue; // dev folders are not part of the folders you built
      const rest = cat === '' ? c : c.slice(cat.length + 1);
      children.add(cat === '' ? rest.split('/')[0]! : `${cat}/${rest.split('/')[0]!}`);
    }
    const browseDir = cat === '' && ctx.library.listStations().length > 0 ? [dir(ctx, 'Browse', browseUrl('index'))] : [];
    const dirs = [...children].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true })).map((c) => dir(ctx, c.slice(c.lastIndexOf('/') + 1), listUrl(c)));
    const own = ctx.library.listStations(cat).filter((s) => normalizeFolder(s.collection) === cat).map((s) => stationItem(ctx, s, false));
    const { shown, total } = paged([...browseDir, ...dirs, ...own], query);
    const target = withBack ? back(cat) : null;
    return ok(renderList([...(target ? [previous(ctx, target)] : []), ...shown], total));
  };

  if (path === '/list') return level(normalizeFolder(query.get('cat') ?? ''), true);

  // First screen, shown for the first request after login and whenever nothing else matches.
  const rootPath = path === '' || path === '/' || path === '/index';
  if (LOGIN_PATH.test(path) || (rootPath && (mac || query.get('go') === 'initial'))) {
    if (!dev) return level('', false);
    const existing = new Set(ctx.library.listCollections().map((c) => topFolder(normalizeFolder(c))));
    const extras = devFolders.filter((f) => existing.has(f));
    return ok(renderList([dir(ctx, 'Radio stations', '/list?tid=1'), ...extras.map((f) => dir(ctx, f, listUrl(f)))]));
  }
  return null;
}
