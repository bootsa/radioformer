import assert from 'node:assert/strict';
import net from 'node:net';
import { test } from 'node:test';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';
import { SqliteLibrary } from './library.ts';

const TOKEN = 'test-token-0123456789';
const XML = '<RadioInfo><Table><DB_DALET_ARTIST_NAME>Ana</DB_DALET_ARTIST_NAME><DB_DALET_TITLE_NAME>Song</DB_DALET_TITLE_NAME></Table></RadioInfo>';
const MAC = 'e011516159f8bb18bfdaae427f54ac93';

async function setup(extra: Partial<Parameters<typeof buildApp>[0]> = {}) {
  const library = new SqliteLibrary(openDb(':memory:'));
  const app = await buildApp(
    { WEB_DIR: '/does/not/exist', LOG_LEVEL: 'silent', ADMIN_TOKEN: TOKEN, ALLOW_PRIVATE_UPSTREAMS: false, MAX_STREAMS: 2, ...extra } as Parameters<typeof buildApp>[0],
    library,
  );
  return { app, library };
}
const auth = { authorization: `Bearer ${TOKEN}` };

test('health and version endpoints answer', async () => {
  const { app } = await setup();
  assert.deepEqual((await app.inject('/healthz')).json(), { status: 'ok' });
  assert.equal((await app.inject('/api/v1/version')).json().name, 'Radioformer');
  await app.close();
});

test('stations can be created, read, changed and deleted with the token', async () => {
  const { app } = await setup();
  const created = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac' } });
  assert.equal(created.statusCode, 201);
  const id = created.json().id as number;
  assert.equal(id, 1000);
  assert.equal((await app.inject('/api/v1/stations')).json().length, 1);
  const put = await app.inject({ method: 'PUT', url: `/api/v1/stations/${id}`, headers: auth, payload: { name: 'FIP Radio', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', groups: ['France'] } });
  assert.deepEqual(put.json().groups, ['France']);
  // the older single-value fields are still accepted, as one-item lists
  const old = await app.inject({ method: 'PUT', url: `/api/v1/stations/${id}`, headers: auth, payload: { name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', country: 'fr', language: 'FR', collection: ' Radio France ' } });
  assert.deepEqual([old.json().countries, old.json().languages, old.json().groups], [['FR'], ['fr'], ['Radio France']]);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/stations/${id}`, headers: auth })).statusCode, 204);
  assert.equal((await app.inject(`/api/v1/stations/${id}`)).statusCode, 404);
  await app.close();
});

test('changes are refused without the token, or when no token is configured', async () => {
  const { app } = await setup();
  const payload = { name: 'x', streamUrl: 'http://x/y' };
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/stations', payload })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/stations', headers: { authorization: 'Bearer wrong-wrong-wrong-1' }, payload })).statusCode, 401);
  await app.close();
  const ro = await setup({ ADMIN_TOKEN: undefined } as never);
  assert.equal((await ro.app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload })).statusCode, 403);
  await ro.app.close();
});

test('invalid stations are rejected', async () => {
  const { app } = await setup();
  const res = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'x', streamUrl: 'file:///etc/passwd' } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test('a radio can log in, browse and fetch a station, and is remembered', async () => {
  const { app, library } = await setup();
  library.createStation({ name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none', proxyMode: 'auto', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  const host = { host: 'radio.wifiradiofrontier.com' };
  const login = await app.inject({ url: '/setupapp/Roberts/asp/BrowseXML/loginXML.asp?token=0', headers: host });
  assert.equal(login.body, '<EncryptedToken>3a3f5ac48a1dab4e</EncryptedToken>');
  const root = await app.inject({ url: `/setupapp/Roberts/asp/BrowseXML/loginXML.asp?gofile=&mac=${MAC}&dlang=eng&fver=8&ven=rob29`, headers: host });
  assert.match(root.body, /<StationName>FIP<\/StationName>/); // the first screen lists the stations directly
  assert.doesNotMatch(root.body, /Radio stations/);
  const list = await app.inject({ url: `/list?tid=1&startItems=1&endItems=100&mac=${MAC}`, headers: host });
  assert.match(list.body, /<StationName>FIP<\/StationName>/);
  const detail = await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${MAC}&play`, headers: host });
  assert.match(detail.body, /<StationUrl>https:\/\/icecast\.radiofrance\.fr\/fip-hifi\.aac<\/StationUrl>/);
  assert.equal(detail.headers['cache-control'], 'no-store, no-cache, must-revalidate');
  assert.equal((await app.inject({ url: '/api/v1/radios', headers: auth })).json()[0].mac, MAC);
  await app.close();
});

test('a station with a transformer is played through our proxy', async () => {
  const { app, library } = await setup();
  library.createStation({ name: 'M80', streamUrl: 'https://stream-icy.bauermedia.pt/m80.aac', logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'dalet-xml', proxyMode: 'auto', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  const detail = await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${MAC}`, headers: { host: 'radio.test:8080' } });
  assert.match(detail.body, /<StationUrl>http:\/\/radio\.test:8080\/s\/1000<\/StationUrl>/);
  await app.close();
});

test('the browser still gets the web app at / (no radio parameters)', async () => {
  const { app } = await setup();
  const res = await app.inject('/');
  assert.equal(res.statusCode, 404); // no web build in this test; the radio handler did not claim the request
  await app.close();
});

function fakeIcecast(): Promise<{ port: number; close: () => void }> {
  const server = net.createServer((sock) => {
    sock.on('error', () => {});
    sock.once('data', () => {
      const meta = Buffer.from(`StreamTitle='${XML}';`);
      const block = Buffer.concat([meta, Buffer.alloc((16 - (meta.length % 16)) % 16)]);
      sock.write('ICY 200 OK\r\nContent-Type: audio/aac\r\nicy-metaint: 32\r\n\r\n');
      sock.write(Buffer.alloc(32, 9));
      sock.write(Buffer.concat([Buffer.from([block.length / 16]), block]));
      sock.write(Buffer.alloc(32, 9));
      sock.end(Buffer.from([0]));
    });
  });
  return new Promise((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() })),
  );
}

test('the stream proxy cleans titles for radios that ask for metadata', async () => {
  const fake = await fakeIcecast();
  const { app, library } = await setup({ ALLOW_PRIVATE_UPSTREAMS: true } as never);
  library.createStation({ name: 'Test', streamUrl: `http://127.0.0.1:${fake.port}/live`, logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'dalet-xml', proxyMode: 'proxy', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  const res = await app.inject({ url: '/s/1000', headers: { 'icy-metadata': '1' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['icy-metaint'], '32');
  assert.match(res.rawPayload.toString('latin1'), /StreamTitle='Ana - Song';/);
  const plain = await app.inject({ url: '/s/1000' });
  assert.equal(plain.headers['icy-metaint'], undefined);
  assert.equal(plain.rawPayload.length, 64);
  fake.close();
  await app.close();
});

test('the stream proxy refuses private upstreams by default', async () => {
  const fake = await fakeIcecast();
  const { app, library } = await setup();
  library.createStation({ name: 'Local', streamUrl: `http://127.0.0.1:${fake.port}/live`, logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none', proxyMode: 'proxy', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  assert.equal((await app.inject('/s/1000')).statusCode, 502);
  assert.equal((await app.inject('/s/4242')).statusCode, 404);
  fake.close();
  await app.close();
});

test('Radio-API station lists can be imported', async () => {
  const { app } = await setup();
  const res = await app.inject({
    method: 'POST', url: '/api/v1/import/radioapi', headers: auth,
    payload: [
      { name: 'NDR Info', url: 'http://www.ndr.de/ndrinfo_sh.m3u', logo: 'empty', desc: 'News', proxy: false, category: 'Nachrichten' },
      { name: 'Needs proxy', url: 'https://x.example/stream', proxy: true },
      { name: 'Broken', url: 'ftp://x' },
    ],
  });
  assert.equal(res.json().imported, 2);
  assert.equal(res.json().skipped.length, 1);
  const list = (await app.inject('/api/v1/stations')).json() as { name: string; groups: string[]; proxyMode: string }[];
  assert.deepEqual(list.find((s) => s.name === 'NDR Info')?.groups, ['Nachrichten']);
  assert.equal(list.find((s) => s.name === 'Needs proxy')?.proxyMode, 'proxy');
  await app.close();
});

import http from 'node:http';

test('a station logo is fetched, resized, stored and served, and the radio is told where it is', async () => {
  const img = http.createServer((_q, res) => res.writeHead(200, { 'Content-Type': 'image/svg+xml' }).end('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle cx="150" cy="150" r="100" fill="#c33"/></svg>'));
  await new Promise<void>((r) => img.listen(0, '127.0.0.1', r));
  const { app, library } = await setup({ ALLOW_PRIVATE_UPSTREAMS: true } as never);
  library.createStation({ name: 'FIP', streamUrl: 'http://x/y', logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none', proxyMode: 'direct', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  try {
    const res = await app.inject({ method: 'POST', url: '/api/v1/stations/1000/logo', headers: auth, payload: { url: `http://127.0.0.1:${(img.address() as net.AddressInfo).port}/logo.svg` } });
    assert.equal(res.statusCode, 200);
    const { logoId } = res.json() as { logoId: number };
    const png = await app.inject(`/logo/${logoId}.png`);
    assert.equal(png.headers['content-type'], 'image/png');
    assert.equal(png.rawPayload.subarray(1, 4).toString(), 'PNG');
    const detail = await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${MAC}`, headers: { host: 'radio.test' } });
    assert.match(detail.body, new RegExp(`<Logo>http://radio\\.test/logo/${logoId}\\.png</Logo>`));
    const other = await app.inject({ method: 'POST', url: '/api/v1/stations/1000/logo', headers: auth, payload: { url: 'ftp://nope' } });
    assert.equal(other.statusCode, 422);
  } finally {
    img.close();
    await app.close();
  }
});

test('stations without a logo show the neutral default icon', async () => {
  const { app } = await setup();
  const res = await app.inject('/media/default.png');
  assert.equal(res.headers['content-type'], 'image/png');
  assert.equal(res.rawPayload.subarray(1, 4).toString(), 'PNG');
  await app.close();
});

import { MetadataHub } from './metadata/hub.ts';

function plainIcecast(bytes: number): Promise<{ port: number; close: () => void }> {
  const server = net.createServer((sock) => {
    sock.on('error', () => {});
    sock.once('data', () => {
      sock.write('HTTP/1.0 200 OK\r\nContent-Type: audio/aac\r\n\r\n');
      sock.end(Buffer.alloc(bytes, 5));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ port: (server.address() as net.AddressInfo).port, close: () => server.close() })));
}

test('a station with a metadata source gets its title injected into a stream that has none', async () => {
  const fake = await plainIcecast(40_000);
  const metadata = new MetadataHub({ providers: { fake: { fetch: async () => ({ title: 'Ana - Song', track: null, programme: null, previous: [], next: null, fetchedAt: 0 }) } } });
  const library = new SqliteLibrary(openDb(':memory:'));
  const app = await buildApp({ WEB_DIR: '/x', LOG_LEVEL: 'silent', ADMIN_TOKEN: TOKEN, ALLOW_PRIVATE_UPSTREAMS: true, MAX_STREAMS: 2 } as Parameters<typeof buildApp>[0], library, { metadata });
  library.createStation({ name: 'FIP', streamUrl: `http://127.0.0.1:${fake.port}/live`, logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none', proxyMode: 'auto', groups: [], metadataSource: 'fake:7', titleTemplate: '', directoryId: '', locations: [] });
  try {
  const res = await app.inject({ url: '/s/1000', headers: { 'icy-metadata': '1' } });
  assert.equal(res.headers['icy-metaint'], '16000');
  assert.match(res.rawPayload.toString('latin1'), /StreamTitle='Ana - Song';/);
  const plain = await app.inject('/s/1000');
  assert.equal(plain.headers['icy-metaint'], undefined);
  assert.equal(plain.rawPayload.length, 40_000);
  const detail = await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${MAC}`, headers: { host: 'radio.test' } });
  assert.match(detail.body, /<StationUrl>http:\/\/radio\.test\/s\/1000<\/StationUrl>/); // routed through us because of the source
  const np = await app.inject('/api/v1/stations/1000/now-playing');
  assert.equal(np.json().title, 'Ana - Song');
  assert.equal((await app.inject('/api/v1/stations/4242/now-playing')).statusCode, 404);
  } finally {
    fake.close();
    await app.close();
  }
});

test('an invalid metadata source is rejected', async () => {
  const { app } = await setup();
  const res = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'x', streamUrl: 'http://x/y', metadataSource: 'evil:1;drop' } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test('an unknown metadata provider is rejected, a known one accepted', async () => {
  const { app } = await setup();
  const bad = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'x', streamUrl: 'http://x/y', metadataSource: 'bogus:1' } });
  assert.equal(bad.statusCode, 400);
  const good = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'FIP', streamUrl: 'http://x/y', metadataSource: 'radiofrance:7' } });
  assert.equal(good.statusCode, 201);
  assert.equal(good.json().metadataSource, 'radiofrance:7');
  await app.close();
});

test('a script station sends its own text, as written, and a normal station has the display clean-up', async () => {
  const fake = await plainIcecast(40_000);
  const metadata = new MetadataHub({ providers: { fake: { fetch: async () => ({ title: 'Ana “Song” – live', track: null, programme: null, previous: [], next: null, fetchedAt: 0 }) } } });
  const library = new SqliteLibrary(openDb(':memory:'));
  const app = await buildApp({ WEB_DIR: '/x', LOG_LEVEL: 'silent', ADMIN_TOKEN: TOKEN, ALLOW_PRIVATE_UPSTREAMS: true, MAX_STREAMS: 4 } as Parameters<typeof buildApp>[0], library, { metadata });
  const base = { logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none' as const, proxyMode: 'auto' as const, groups: [], directoryId: '', locations: [] };
  library.createStation({ ...base, name: 'Script', streamUrl: `http://127.0.0.1:${fake.port}/live`, metadataSource: 'script:10', titleTemplate: 'One “raw”\\nline two\\u2028x' });
  library.createStation({ ...base, name: 'Feed', streamUrl: `http://127.0.0.1:${fake.port}/live`, metadataSource: 'fake:1', titleTemplate: '' });
  try {
    const bad = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'x', streamUrl: 'http://x/y', metadataSource: 'script:' } });
    assert.equal(bad.statusCode, 400);
    const ok = await app.inject({ method: 'POST', url: '/api/v1/stations', headers: auth, payload: { name: 'S', streamUrl: 'http://x/y', metadataSource: 'script:10', titleTemplate: 'a\nb' } });
    assert.equal(ok.statusCode, 201);
    const script = await app.inject({ url: '/s/1000', headers: { 'icy-metadata': '1' } });
    assert.ok(script.rawPayload.toString('utf8').includes("StreamTitle='One “raw”\nline two\u2028x';"));
    const feed = await app.inject({ url: '/s/1001', headers: { 'icy-metadata': '1' } });
    assert.ok(feed.rawPayload.toString('utf8').includes("StreamTitle='Ana \"Song\" - live';")); // curly quotes and the dash cleaned for the display
  } finally {
    fake.close();
    await app.close();
  }
});

test('groups: bulk edits of any list, whole groups renamed and deleted, and developer mode is a setting', async () => {
  const { app, library } = await setup();
  const base = { logoId: null, description: '', languages: [], tags: [], transformer: 'none' as const, proxyMode: 'direct' as const, metadataSource: '', titleTemplate: '', directoryId: '', locations: [] };
  const mk = (name: string, groups: string[], countries: string[] = []) => library.createStation({ ...base, name, streamUrl: `http://x/${name}`, groups, countries });
  const a = mk('A', ['UK/BBC'], ['GB']);
  const b = mk('B', ['UK']);
  const c = mk('C', []);
  const t = mk('T', ['TESTS']);
  const post = (url: string, payload: unknown, headers: Record<string, string> | undefined = auth) => app.inject({ method: 'POST', url, headers, payload: payload as object });
  try {
    assert.equal((await post('/api/v1/stations/bulk', { ids: [c.id], field: 'tags', add: ['x'] }, {})).statusCode, 401);
    // add and remove on several stations at once; a station that already has the value is not counted
    const tags = await post('/api/v1/stations/bulk', { ids: [a.id, b.id, c.id], field: 'tags', add: [' Pop ', 'news'] });
    assert.equal(tags.json().changed, 3);
    assert.deepEqual(library.getStation(a.id)?.tags, ['pop', 'news']);
    assert.equal((await post('/api/v1/stations/bulk', { ids: [a.id], field: 'tags', add: ['pop'] })).json().changed, 0);
    await post('/api/v1/stations/bulk', { ids: [a.id, b.id], field: 'tags', remove: ['news'] });
    assert.deepEqual(library.getStation(b.id)?.tags, ['pop']);
    // a station can have several countries and several groups
    await post('/api/v1/stations/bulk', { ids: [b.id], field: 'countries', add: ['gb', 'ie'] });
    assert.deepEqual(library.getStation(b.id)?.countries, ['GB', 'IE']);
    await post('/api/v1/stations/bulk', { ids: [b.id, c.id], field: 'groups', add: [' World / Europe '] });
    assert.deepEqual(library.getStation(b.id)?.groups, ['UK', 'World/Europe']);
    assert.deepEqual(library.getStation(c.id)?.groups, ['World/Europe']);
    await post('/api/v1/stations/bulk', { ids: [c.id], field: 'groups', set: ['Solo'] });
    assert.deepEqual(library.getStation(c.id)?.groups, ['Solo']);
    assert.equal((await post('/api/v1/stations/bulk', { ids: [c.id], field: 'nonsense', add: ['x'] })).statusCode, 400);
    // groups move and nest
    const rename = await post('/api/v1/groups/rename', { from: 'UK', to: 'World/Europe/UK' });
    assert.equal(rename.json().changed, 2); // A (UK/BBC) and B (UK)
    assert.deepEqual(library.getStation(a.id)?.groups, ['World/Europe/UK/BBC']);
    assert.deepEqual(library.getStation(b.id)?.groups, ['World/Europe/UK', 'World/Europe']);
    const del = await post('/api/v1/groups/delete', { path: 'World/Europe/UK' });
    assert.equal(del.json().changed, 2); // the stations stay; sub-groups move up
    assert.deepEqual(library.getStation(a.id)?.groups, ['World/Europe/BBC']);
    assert.deepEqual(library.getStation(b.id)?.groups, ['World/Europe']); // it was already in the parent: no repeat
    assert.equal((await post('/api/v1/groups/delete', { path: ' / ' })).statusCode, 400);
    assert.equal((await post('/api/v1/groups/rename', { from: 'World', to: 'World/Europe/Inner' })).statusCode, 400);
    // the radio: TESTS only in developer mode
    const first = await app.inject({ url: `/?go=initial&mac=${MAC}`, headers: { host: 'radio.test' } });
    assert.match(first.body, /<Title>World<\/Title>/);
    assert.doesNotMatch(first.body, /TESTS/);
    assert.equal((await app.inject('/api/v1/settings')).json().dev, false);
    const on = await app.inject({ method: 'PUT', url: '/api/v1/settings', headers: auth, payload: { dev: true } });
    assert.equal(on.json().dev, true);
    const dev = await app.inject({ url: `/?go=initial&mac=${MAC}`, headers: { host: 'radio.test' } });
    assert.match(dev.body, /<Title>Radio stations<\/Title>/);
    assert.match(dev.body, /<Title>TESTS<\/Title>/);
    assert.deepEqual(library.getStation(t.id)?.groups, ['TESTS']);
  } finally {
    await app.close();
  }
});

test('the device name is a setting, shared by the control interface and the media renderer, and changeable while running', async () => {
  const library = new SqliteLibrary(openDb(':memory:'));
  const app = await buildApp({ WEB_DIR: '/x', LOG_LEVEL: 'silent', ADMIN_TOKEN: TOKEN, ALLOW_PRIVATE_UPSTREAMS: false, MAX_STREAMS: 2 } as Parameters<typeof buildApp>[0], library);
  try {
    assert.equal((await app.inject('/api/v1/settings')).json().deviceName, '');
    assert.equal((await app.inject({ method: 'PUT', url: '/api/v1/settings', payload: { deviceName: 'X' } })).statusCode, 401);
    const set = await app.inject({ method: 'PUT', url: '/api/v1/settings', headers: auth, payload: { deviceName: '  Prancehall  ' } });
    assert.equal(set.json().deviceName, 'Prancehall');
    assert.equal(set.json().dev, false); // changing the name leaves developer mode alone
    assert.equal((await app.inject({ method: 'PUT', url: '/api/v1/settings', headers: auth, payload: { deviceName: 'x'.repeat(61) } })).statusCode, 400);
    assert.equal(library.getSetting('deviceName'), 'Prancehall');
    await app.inject({ method: 'PUT', url: '/api/v1/settings', headers: auth, payload: { dev: true } });
    assert.equal((await app.inject('/api/v1/settings')).json().deviceName, 'Prancehall'); // and the other way round
  } finally {
    await app.close();
  }
});

test('a device id made only of zeros is not registered as a radio', async () => {
  const { app, library } = await setup();
  library.createStation({ name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', logoId: null, description: '', countries: [], languages: [], tags: [], transformer: 'none', proxyMode: 'auto', groups: [], metadataSource: '', titleTemplate: '', directoryId: '', locations: [] });
  try {
    await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${'0'.repeat(32)}`, headers: { host: 'radio.test' } });
    assert.equal(((await app.inject({ url: '/api/v1/radios', headers: auth })).json() as unknown[]).length, 0);
    await app.inject({ url: `/?sSearchtype=3&Search=1000&mac=${MAC}`, headers: { host: 'radio.test' } });
    assert.equal(((await app.inject({ url: '/api/v1/radios', headers: auth })).json() as unknown[]).length, 1);
  } finally {
    await app.close();
  }
});

test('radio models can be imported from the page, listed and removed', async () => {
  const { app } = await setup();
  const model = { id: 'my-radio', name: 'My Radio', match: 'my radio', display: { base: 'none', replace: { '~': '-' } } };
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/models/import', payload: { profile: model } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/models/import', headers: auth, payload: { profile: { id: 'Bad' } } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/models/import', headers: auth, payload: {} })).statusCode, 400);
  const ok = await app.inject({ method: 'POST', url: '/api/v1/models/import', headers: auth, payload: { profile: model } });
  assert.deepEqual(ok.json().added, ['my-radio']);
  const list = (await app.inject('/api/v1/models')).json();
  assert.deepEqual([list.builtin.map((m: { id: string }) => m.id), list.imported.map((m: { id: string }) => m.id)], [['roberts-stream-94i'], ['my-radio']]);
  // a private address is not fetched
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/models/import', headers: auth, payload: { url: 'http://127.0.0.1/model.json' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/v1/models/nope', headers: auth })).statusCode, 404);
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/v1/models/my-radio', headers: auth })).statusCode, 200);
  assert.deepEqual((await app.inject('/api/v1/models')).json().imported, []);
  await app.close();
});

const FEED_XML = `<rss><channel><title>The Show</title><description>About</description>
<item><title>Ep two</title><guid>2</guid><pubDate>Tue, 02 Jan 2024 10:00:00 GMT</pubDate><enclosure url="https://cdn.example/2.mp3" type="audio/mpeg"/><itunes:duration>600</itunes:duration></item>
<item><title>Ep one</title><guid>1</guid><pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate><enclosure url="https://cdn.example/1.mp3" type="audio/mpeg"/></item></channel></rss>`;

async function podcastSetup() {
  const library = new SqliteLibrary(openDb(':memory:'));
  const fetched: string[] = [];
  const app = await buildApp(
    { WEB_DIR: '/does/not/exist', LOG_LEVEL: 'silent', ADMIN_TOKEN: TOKEN, ALLOW_PRIVATE_UPSTREAMS: false, MAX_STREAMS: 2 } as Parameters<typeof buildApp>[0],
    library,
    { fetchText: async (url) => (fetched.push(url), url.includes('bad') ? '<rss><channel><title>x</title></channel></rss>' : FEED_XML) },
  );
  return { app, library, fetched };
}

test('podcasts: add by feed address, list, episodes, remove', async () => {
  const { app } = await podcastSetup();
  const feed = 'https://pod.example/feed.xml';
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/podcasts', payload: { url: feed } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/podcasts', headers: auth, payload: { url: 'nonsense' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/podcasts', headers: auth, payload: { url: 'https://pod.example/bad.xml' } })).statusCode, 400); // no episodes
  const add = await app.inject({ method: 'POST', url: '/api/v1/podcasts', headers: auth, payload: { url: feed } });
  assert.equal(add.statusCode, 201);
  assert.deepEqual([add.json().title, add.json().episodes], ['The Show', 2]);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/podcasts', headers: auth, payload: { url: feed } })).json().episodes, 2); // again: no duplicates
  assert.equal((await app.inject('/api/v1/podcasts')).json().length, 1);
  const eps = (await app.inject(`/api/v1/podcasts/${add.json().id}/episodes`)).json();
  assert.deepEqual(eps.map((e: { title: string }) => e.title), ['Ep two', 'Ep one']);
  const imp = await app.inject({ method: 'POST', url: '/api/v1/podcasts/import-opml', headers: auth, payload: { opml: '<opml><body><outline text="A" xmlUrl="https://pod2.example/feed"/><outline text="B" xmlUrl="https://pod.example/bad.xml"/></body></opml>' } });
  assert.deepEqual([imp.json().added, imp.json().failed.length], [['The Show'], 1]);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/podcasts/${add.json().id}`, headers: auth })).statusCode, 200);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/podcasts/${add.json().id}`, headers: auth })).statusCode, 404);
  await app.close();
});

test('podcasts show on the radio as a folder with episodes that look like stations', async () => {
  const { app } = await podcastSetup();
  await app.inject({ method: 'POST', url: '/api/v1/podcasts', headers: auth, payload: { url: 'https://pod.example/feed.xml' } });
  const root = (await app.inject({ url: `/setupapp/Roberts/asp/BrowseXML/loginXML.asp?gofile=&mac=${MAC}&dlang=eng`, headers: { host: 'radio.test' } })).body;
  assert.match(root, /<Title>Podcasts<\/Title>/);
  const list = (await app.inject('/list?tid=1&pod=list')).body;
  assert.match(list, /<Title>The Show<\/Title>/);
  const eps = (await app.inject('/list?tid=1&pod=1')).body;
  assert.match(eps, /<StationName>Ep two<\/StationName>/);
  assert.match(eps, /<StationId>10000000[12]<\/StationId>/);
  const one = (await app.inject({ url: '/?sSearchtype=3&Search=100000001', headers: { host: 'radio.test' } })).body;
  assert.match(one, /<StationUrl>[^<]*\/e\/1<\/StationUrl>/);
  assert.match(one, /<StationFormat>Podcast<\/StationFormat>/);
  await app.close();
});

test('users: the admin creates them, each signs in with their own token and keeps favourites that show on their radio', async () => {
  const { app, library } = await setup();
  const station = library.createStation({ name: 'FIP', streamUrl: 'https://icecast.radiofrance.fr/fip-hifi.aac', logoId: null, description: '', countries: [], languages: [], locations: [], tags: [], transformer: 'none', proxyMode: 'auto', groups: [], metadataSource: '', titleTemplate: '', directoryId: '' } as never);
  const other = library.createStation({ name: 'Other', streamUrl: 'https://example.org/o.mp3', logoId: null, description: '', countries: [], languages: [], locations: [], tags: [], transformer: 'none', proxyMode: 'auto', groups: [], metadataSource: '', titleTemplate: '', directoryId: '' } as never);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/users', payload: { name: 'Ana' } })).statusCode, 401);
  const made = await app.inject({ method: 'POST', url: '/api/v1/users', headers: auth, payload: { name: 'Ana' } });
  assert.equal(made.statusCode, 201);
  const { id, token } = made.json() as { id: number; token: string };
  assert.ok(token.length >= 30);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/users', headers: auth, payload: { name: 'ana' } })).statusCode, 409); // names are unique, whatever the case
  assert.ok(!JSON.stringify((await app.inject({ method: 'GET', url: '/api/v1/users', headers: auth })).json()).includes(token)); // the token is not listed
  // her own token works as a bearer token for her favourites, but is not an admin token
  const hers = { authorization: `Bearer ${token}` };
  assert.equal((await app.inject({ method: 'PUT', url: `/api/v1/users/${id}/favourites/${station.id}`, headers: hers })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/users', headers: hers, payload: { name: 'Eve' } })).statusCode, 401);
  assert.equal((await app.inject({ method: 'PUT', url: `/api/v1/users/${id}/favourites/${other.id}` })).statusCode, 401);
  assert.deepEqual((await app.inject({ method: 'GET', url: `/api/v1/users/${id}/favourites`, headers: auth })).json(), [station.id]);
  // signing in sets a cookie that identifies her
  const login = await app.inject({ method: 'POST', url: '/api/v1/login', payload: { token } });
  assert.equal(login.statusCode, 200);
  assert.equal(login.json().user.name, 'Ana');
  const cookie = String(login.headers['set-cookie']).split(';')[0]!;
  const session = (await app.inject({ method: 'GET', url: '/api/v1/session', headers: { cookie } })).json();
  assert.deepEqual([session.admin, session.user.name], [false, 'Ana']);
  assert.equal((await app.inject({ method: 'POST', url: '/api/v1/login', payload: { token: 'wrong' } })).statusCode, 401);
  // her radio shows her favourites
  library.touchRadio(MAC, '10.0.0.9');
  const radioId = library.listRadios()[0]!.id;
  assert.equal((await app.inject({ method: 'PUT', url: `/api/v1/radios/${radioId}/user`, headers: auth, payload: { userId: id } })).statusCode, 200);
  const root = (await app.inject({ url: `/setupapp/Roberts/asp/BrowseXML/loginXML.asp?gofile=&mac=${MAC}&dlang=eng`, headers: { host: 'radio.test' } })).body;
  assert.match(root, /<Title>Favourites<\/Title>/);
  const favs = (await app.inject({ url: `/list?tid=1&fav=1&mac=${MAC}`, headers: { host: 'radio.test' } })).body;
  assert.match(favs, /<StationName>FIP<\/StationName>/);
  assert.doesNotMatch(favs, /Other/);
  // a new token ends her old session
  const fresh = (await app.inject({ method: 'POST', url: `/api/v1/users/${id}/token`, headers: auth })).json() as { token: string };
  assert.notEqual(fresh.token, token);
  assert.equal((await app.inject({ method: 'GET', url: '/api/v1/session', headers: { cookie } })).json().user, null);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/v1/users/${id}`, headers: auth })).statusCode, 200);
  await app.close();
});
