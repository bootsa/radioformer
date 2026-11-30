import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Station, type LibraryReader } from '@radioformer/core';
import { handleXml, type XmlContext } from './index.ts';

const stations: Station[] = [
  Station.parse({ id: 1000, name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', description: 'Eclectic & fresh' }),
  Station.parse({ id: 1002, name: 'FIP Jazz', streamUrl: 'https://icecast.radiofrance.fr/fipjazz-hifi.aac', directoryId: '4779848458711058' }),
  Station.parse({ id: 1001, name: 'M80', streamUrl: 'https://stream-icy.bauermedia.pt/m80.aac', collection: 'Portugal' }),
];
const library: LibraryReader = {
  listStations: () => [...stations].sort((a, b) => a.name.localeCompare(b.name)),
  getStation: (id) => stations.find((s) => s.id === id) ?? null,
  getStationByDirectoryId: (d) => stations.find((s) => s.directoryId === d) ?? null,
};
const seen: string[] = [];
const ctx: XmlContext = {
  library,
  url: (p) => `http://radio.test:8080${p}`,
  streamUrl: (s) => `http://radio.test:8080/s/${s.id}`,
  logoUrl: () => 'http://radio.test:8080/media/default.png',
  radioSeen: (m) => seen.push(m),
};
const q = (s: string) => new URLSearchParams(s);

test('login without a mac returns the fixed token', () => {
  const r = handleXml('/setupapp/Roberts/asp/BrowseXML/loginXML.asp', q('token=0'), ctx)!;
  assert.equal(r.body, '<EncryptedToken>3a3f5ac48a1dab4e</EncryptedToken>');
  assert.equal(r.contentType, 'text/plain;charset=UTF-8');
});

test('login with a mac shows the folders and unfiled stations directly, and remembers the radio', () => {
  const r = handleXml('/setupapp/Roberts/asp/BrowseXML/loginXML.asp', q('gofile=&mac=e011516159f8bb18bfdaae427f54ac93&dlang=eng&fver=8&ven=rob29'), ctx)!;
  assert.match(r.body, /<Title>Portugal<\/Title>/);
  assert.match(r.body, /<UrlDir>http:\/\/radio\.test:8080\/list\?tid=1&amp;cat=Portugal<\/UrlDir>/);
  assert.match(r.body, /<StationName>FIP<\/StationName>/);
  assert.doesNotMatch(r.body, /Radio stations/);
  assert.doesNotMatch(r.body, /<ItemType>Previous<\/ItemType>/); // this is the first screen
  assert.deepEqual(seen, ['e011516159f8bb18bfdaae427f54ac93']);
});

test('in developer mode the first screen has "Radio stations" and the dev folders side by side', () => {
  const r = handleXml('/', q('go=initial&mac=aa'), { ...ctx, dev: true, devFolders: ['Portugal', 'Missing'] })!;
  assert.match(r.body, /<Title>Radio stations<\/Title>/);
  assert.match(r.body, /<UrlDir>http:\/\/radio\.test:8080\/list\?tid=1<\/UrlDir>/);
  assert.match(r.body, /<Title>Portugal<\/Title>/);
  assert.doesNotMatch(r.body, /Missing/); // only dev folders that exist
  assert.match(r.body, /<ItemCount>2<\/ItemCount>/);
  const inside = handleXml('/list', q('tid=1'), { ...ctx, dev: true, devFolders: ['Portugal'] })!;
  assert.match(inside.body, /<ItemType>Previous<\/ItemType>/);
  assert.doesNotMatch(inside.body, /<Title>Portugal<\/Title>/); // not inside "Radio stations"
  assert.match(inside.body, /<StationName>FIP<\/StationName>/);
  const off = handleXml('/', q('go=initial&mac=aa'), { ...ctx, devFolders: ['Portugal'] })!;
  assert.doesNotMatch(off.body, /Portugal/); // switched off: the dev folder is nowhere
  const query = handleXml('/', q('go=initial&mac=aa&dev=true'), { ...ctx, devFolders: ['Portugal'] })!;
  assert.match(query.body, /<Title>Radio stations<\/Title>/); // a ?dev attribute turns it on for a request
  assert.doesNotMatch(handleXml('/', q('go=initial&mac=aa&dev=false'), { ...ctx, dev: true, devFolders: ['Portugal'] })!.body, /Radio stations/);
});

test('the list shows folders first, then the stations that are in no folder (with a way back in developer mode)', () => {
  const r = handleXml('/list', q('tid=1&startItems=1&endItems=100&mac=aa'), { ...ctx, dev: true })!;
  assert.match(r.body, /<ItemType>Previous<\/ItemType>/);
  assert.match(r.body, /<Title>Portugal<\/Title>/);
  assert.match(r.body, /<StationName>FIP<\/StationName>/);
  assert.doesNotMatch(r.body, /M80/);
  assert.doesNotMatch(r.body, /StationUrl/); // list entries are summaries
});

test('folders nest: a folder lists its sub-folders and its own stations, and each level leads back to its parent', () => {
  const nested: Station[] = [
    Station.parse({ id: 2000, name: 'Radio 2', streamUrl: 'http://x/2', collection: 'UK/BBC' }),
    Station.parse({ id: 2001, name: 'Heart', streamUrl: 'http://x/3', collection: 'UK' }),
    Station.parse({ id: 2002, name: 'Radio 4', streamUrl: 'http://x/4', collection: 'UK/BBC/Talk' }),
  ];
  const lib: LibraryReader = {
    listStations: () => nested,
    getStation: (id) => nested.find((s) => s.id === id) ?? null,
    getStationByDirectoryId: () => null,
  };
  const c = { ...ctx, library: lib };
  const top = handleXml('/', q('go=initial&mac=aa'), c)!.body;
  assert.match(top, /<Title>UK<\/Title>/);
  assert.doesNotMatch(top, /BBC/); // only the folders directly inside
  const uk = handleXml('/list', q('tid=1&cat=UK'), c)!.body;
  assert.match(uk, /<Title>BBC<\/Title>/);
  assert.match(uk, /cat=UK%2FBBC/);
  assert.match(uk, /<StationName>Heart<\/StationName>/);
  assert.doesNotMatch(uk, /Radio 2|Talk/);
  assert.match(uk, /<UrlPrevious>http:\/\/radio\.test:8080\/\?go=initial<\/UrlPrevious>/); // a top-level folder leads back to the first screen
  const bbc = handleXml('/list', q('tid=1&cat=UK%2FBBC'), c)!.body;
  assert.match(bbc, /<Title>Talk<\/Title>/);
  assert.match(bbc, /<StationName>Radio 2<\/StationName>/);
  assert.match(bbc, /<UrlPrevious>[^<]*cat=UK<\/UrlPrevious>/); // a sub-folder leads back to its parent
  const detail = handleXml('/setupapp/Roberts/asp/BrowseXML/Search.asp', q('sSearchtype=3&Search=2000&mac=aa'), c)!.body;
  assert.match(detail, /<UrlPrevious>[^<]*cat=UK%2FBBC<\/UrlPrevious>/);
});

test('a collection lists its stations', () => {
  const r = handleXml('/list', q('tid=1&cat=Portugal'), ctx)!;
  assert.match(r.body, /<StationName>M80<\/StationName>/);
});

test('a station detail request carries the playable URL, escaped', () => {
  const r = handleXml('/', q('sSearchtype=3&Search=1000&mac=aa&play'), ctx)!;
  assert.match(r.body, /<StationUrl>http:\/\/radio\.test:8080\/s\/1000<\/StationUrl>/);
  assert.match(r.body, /<StationDesc>Eclectic &amp; fresh<\/StationDesc>/);
  assert.match(r.body, /<Logo>http:\/\/radio\.test:8080\/media\/default\.png<\/Logo>/);
});

test('an unknown station id gives a polite list, not an error status', () => {
  const r = handleXml('/', q('sSearchtype=3&Search=99999&mac=aa'), ctx)!;
  assert.equal(r.status, 200);
  assert.match(r.body, /No item found/);
});

test('long lists are paged to protect the radio', () => {
  const many: Station[] = Array.from({ length: 450 }, (_, i) => Station.parse({ id: 2000 + i, name: `S${String(i).padStart(3, '0')}`, streamUrl: 'http://x/y', collection: 'Big' }));
  const big: XmlContext = { ...ctx, library: { ...library, listStations: () => many } };
  const first = handleXml('/list', q('tid=1&cat=Big&startItems=1&endItems=500'), big)!;
  assert.equal((first.body.match(/<ItemType>Station<\/ItemType>/g) ?? []).length, 200);
  assert.match(first.body, /<ItemCount>450<\/ItemCount>/);
  const third = handleXml('/list', q('tid=1&cat=Big&startItems=401&endItems=500'), big)!;
  assert.equal((third.body.match(/<ItemType>Station<\/ItemType>/g) ?? []).length, 50);
});

test('paths of other protocols are not ours', () => {
  assert.equal(handleXml('/api/v1/stations', q(''), ctx), null);
});

test('a station with a directory id is shown, and found, under that id', () => {
  const list = handleXml('/list', q('tid=1'), ctx)!.body;
  assert.match(list, /<StationId>4779848458711058<\/StationId>/);
  assert.doesNotMatch(list, /<StationId>1002<\/StationId>/);
  const detail = handleXml('/setupapp/Roberts/asp/BrowseXML/Search.asp', q('sSearchtype=3&Search=4779848458711058&mac=e011516159f8bb18bfdaae427f54ac93'), ctx)!.body;
  assert.match(detail, /FIP Jazz/);
  assert.match(detail, /<StationId>4779848458711058<\/StationId>/);
});

test('Browse: the stations by language, country, tag and location, with names for the codes', () => {
  const many: Station[] = [
    Station.parse({ id: 1, name: 'Rádio Comercial', streamUrl: 'http://x/1', language: 'pt', country: 'PT', tags: ['pop'], location: 'Portugal > Lisboa' }),
    Station.parse({ id: 2, name: 'M80', streamUrl: 'http://x/2', language: 'pt', country: 'PT', tags: ['pop', 'oldies'] }),
    Station.parse({ id: 3, name: 'BBC Radio 6 Music', streamUrl: 'http://x/3', language: 'en', country: 'GB', tags: ['alt'], collection: 'UK/BBC' }),
    Station.parse({ id: 4, name: 'Secret test', streamUrl: 'http://x/4', language: 'xx', collection: 'TESTS' }),
  ];
  const lib: LibraryReader = {
    listStations: () => many,
    getStation: (id) => many.find((s) => s.id === id) ?? null,
    getStationByDirectoryId: () => null,
  };
  const c: XmlContext = { ...ctx, library: lib, devFolders: ['TESTS'] };
  const top = handleXml('/', q('go=initial&mac=aa'), c)!.body;
  assert.match(top, /<Title>Browse<\/Title>/);
  const index = handleXml('/list', q('tid=1&browse=index'), c)!.body;
  for (const t of ['By language', 'By country', 'By tag', 'By location']) assert.match(index, new RegExp(`<Title>${t}</Title>`));
  const langs = handleXml('/list', q('tid=1&browse=language'), c)!.body;
  assert.match(langs, /<Title>English \(1\)<\/Title>/);
  assert.match(langs, /<Title>Portuguese \(2\)<\/Title>/);
  assert.doesNotMatch(langs, /xx/); // the dev folder's station is not offered
  const countries = handleXml('/list', q('tid=1&browse=country'), c)!.body;
  assert.match(countries, /<Title>Portugal \(2\)<\/Title>/);
  assert.match(countries, /<Title>United Kingdom \(1\)<\/Title>/);
  const pop = handleXml('/list', q('tid=1&browse=tag&value=pop'), c)!.body;
  assert.match(pop, /<StationName>M80<\/StationName>/);
  assert.match(pop, /<StationName>Rádio Comercial<\/StationName>/);
  assert.doesNotMatch(pop, /BBC/);
  assert.match(pop, /<UrlPrevious>[^<]*browse=tag<\/UrlPrevious>/);
  const where = handleXml('/list', q('tid=1&browse=location&value=Portugal%20%3E%20Lisboa'), c)!.body;
  assert.match(where, /Rádio Comercial/);
  const withDev = handleXml('/list', q('tid=1&browse=language&dev=true'), c)!.body;
  assert.match(withDev, /xx \(1\)/);
});

test('a station in several groups is listed in each; Browse by country keeps the groups together inside a country', () => {
  const list: Station[] = [
    Station.parse({ id: 1, name: 'BBC Radio 2', streamUrl: 'http://x/1', countries: ['GB'], groups: ['BBC'] }),
    Station.parse({ id: 2, name: 'Euronews', streamUrl: 'http://x/2', countries: ['GB', 'FR'], groups: ['News', 'BBC'] }),
    Station.parse({ id: 3, name: 'Heart', streamUrl: 'http://x/3', countries: ['GB'] }),
    Station.parse({ id: 4, name: 'FIP', streamUrl: 'http://x/4', countries: ['FR'] }),
  ];
  const lib: LibraryReader = { listStations: () => list, getStation: (id) => list.find((s) => s.id === id) ?? null, getStationByDirectoryId: () => null };
  const c: XmlContext = { ...ctx, library: lib };
  const bbc = handleXml('/list', q('tid=1&cat=BBC'), c)!.body;
  assert.match(bbc, /<StationName>BBC Radio 2<\/StationName>/);
  assert.match(bbc, /<StationName>Euronews<\/StationName>/);
  const news = handleXml('/list', q('tid=1&cat=News'), c)!.body;
  assert.match(news, /<StationName>Euronews<\/StationName>/); // in two groups, so in two folders
  const top = handleXml('/', q('go=initial&mac=aa'), c)!.body;
  assert.match(top, /<StationName>Heart<\/StationName>/); // not in a group: listed directly
  assert.match(top, /<StationName>FIP<\/StationName>/);
  assert.doesNotMatch(top, /BBC Radio 2/); // in a group: only inside it
  const gb = handleXml('/list', q('tid=1&browse=country&value=GB'), c)!.body;
  assert.match(gb, /<Title>BBC<\/Title>/);
  assert.match(gb, /<Title>News<\/Title>/);
  assert.match(gb, /<StationName>Heart<\/StationName>/);
  assert.doesNotMatch(gb, /FIP/);
  const gbBbc = handleXml('/list', q('tid=1&browse=country&value=GB&cat=BBC'), c)!.body;
  assert.match(gbBbc, /<StationName>BBC Radio 2<\/StationName>/);
  assert.match(gbBbc, /<UrlPrevious>[^<]*browse=country&amp;value=GB<\/UrlPrevious>/); // back to the country
  const fr = handleXml('/list', q('tid=1&browse=country&value=FR'), c)!.body;
  assert.match(fr, /<Title>BBC<\/Title>/); // Euronews is French too, so its groups show here
  assert.match(fr, /<StationName>FIP<\/StationName>/);
  assert.doesNotMatch(fr, /BBC Radio 2/);
});

test('Browse by tag drills down through tag paths, with "All" for everything below a level', () => {
  const list: Station[] = [
    Station.parse({ id: 1, name: 'Radio Four', streamUrl: 'http://x/1', tags: ['news'] }),
    Station.parse({ id: 2, name: 'World Service', streamUrl: 'http://x/2', tags: ['news/international'] }),
    Station.parse({ id: 3, name: 'Markets Now', streamUrl: 'http://x/3', tags: ['news/international/economic', 'talk'] }),
    Station.parse({ id: 4, name: 'Jazz FM', streamUrl: 'http://x/4', tags: ['jazz'] }),
  ];
  const lib: LibraryReader = { listStations: () => list, getStation: (id) => list.find((s) => s.id === id) ?? null, getStationByDirectoryId: () => null };
  const c: XmlContext = { ...ctx, library: lib };
  const top = handleXml('/list', q('tid=1&browse=tag'), c)!.body;
  assert.match(top, /<Title>news \(3\)<\/Title>/);
  assert.match(top, /<Title>jazz \(1\)<\/Title>/);
  assert.doesNotMatch(top, /international|StationName/); // only the first level, no loose stations here
  const news = handleXml('/list', q('tid=1&browse=tag&value=news'), c)!.body;
  assert.match(news, /<Title>All news \(3\)<\/Title>/);
  assert.match(news, /<Title>international \(2\)<\/Title>/);
  assert.match(news, /<StationName>Radio Four<\/StationName>/); // the station tagged just "news"
  assert.doesNotMatch(news, /World Service/);
  assert.match(news, /<UrlPrevious>[^<]*browse=tag<\/UrlPrevious>/);
  const all = handleXml('/list', q('tid=1&browse=tag&value=news&all=1'), c)!.body;
  for (const n of ['Radio Four', 'World Service', 'Markets Now']) assert.match(all, new RegExp(`<StationName>${n}</StationName>`));
  assert.doesNotMatch(all, /Jazz/);
  const intl = handleXml('/list', q('tid=1&browse=tag&value=news%2Finternational'), c)!.body;
  assert.match(intl, /<Title>economic \(1\)<\/Title>/);
  assert.match(intl, /<StationName>World Service<\/StationName>/);
  assert.match(intl, /<UrlPrevious>[^<]*value=news<\/UrlPrevious>/); // one level up
  const leaf = handleXml('/list', q('tid=1&browse=tag&value=news%2Finternational%2Feconomic'), c)!.body;
  assert.match(leaf, /<StationName>Markets Now<\/StationName>/);
  assert.doesNotMatch(leaf, /All /); // nothing below it
});
