import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import { APP_NAME, EPISODE_ID_BASE, isInside, LIST_FIELDS, normalizeFolder, renderTitle, SCRIPT_SOURCE, scriptPage, Station, toDisplayText } from '@radioformer/core';
import { handleXml } from '@radioformer/protocol-xml';
import { connectStream } from '@radioformer/stream';
import { z } from 'zod';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { clearSessionCookie, clearUserCookie, constantTimeEqual, isAdmin, setSessionCookie } from './auth.ts';
import type { Config } from './config.ts';
import { convertRadioApi } from './import-radioapi.ts';
import { NewStation, type SqliteLibrary } from './library.ts';
import { MetadataHub } from './metadata/hub.ts';
import { fetchImage, getDefaultLogo, sha256, toRadioPng } from './logos.ts';
import { assertPublicUpstream } from './net-guard.ts';
import { searchDirectory } from './directory.ts';
import { isRadioHost, passthrough } from './passthrough.ts';
import { startFacade } from './facade-server.ts';
import { startUpnpFace } from './upnp/server.ts';
import { rendererUuid } from './ssdp.ts';
import { registerRadioRoutes } from './radio-routes.ts';
import { RadioManager } from './radios.ts';
import { ModelStore, fetchModelFile } from './models.ts';
import { PodcastService, fetchPublicText } from './podcasts.ts';
import { hashToken, newUserToken, setUserCookie, userIdOf, userSessionValue } from './auth.ts';
import { Readable } from 'node:stream';

export const VERSION = '0.1.0';

type AppConfig = Pick<Config, 'WEB_DIR' | 'LOG_LEVEL' | 'ADMIN_TOKEN' | 'PUBLIC_URL' | 'ALLOW_PRIVATE_UPSTREAMS' | 'MAX_STREAMS'> &
  Partial<Pick<Config, 'FSAPI_FACE_PORT' | 'FSAPI_FACE_PIN' | 'FSAPI_FACE_RADIO' | 'FSAPI_FACE_NAME' | 'FSAPI_FACE_ASSET_URL' | 'UPNP_FACE_PORT' | 'UPNP_FACE_NAME' | 'UPNP_FACE_RADIO' | 'UPNP_FACE_UUID' | 'UPNP_FACE_PUBLIC_URL' | 'UPNP_FACE_MODE' | 'UPNP_FACE_METADATA' | 'DISPLAY_PROFILE' | 'DEV_FOLDERS'>>;

function baseUrl(req: FastifyRequest, config: AppConfig): string {
  if (config.PUBLIC_URL) return config.PUBLIC_URL.replace(/\/$/, '');
  return `http://${req.headers.host ?? 'localhost'}`;
}

export async function buildApp(config: AppConfig, library: SqliteLibrary, deps: { metadata?: MetadataHub; fetchText?: (url: string) => Promise<string> } = {}): Promise<FastifyInstance> {
  const metadata = deps.metadata ?? new MetadataHub();
  const app = Fastify({ logger: config.LOG_LEVEL === 'silent' ? false : { level: config.LOG_LEVEL } });
  let active = 0;

  const models = new ModelStore(library);
  const podcasts = new PodcastService(library, deps.fetchText ?? ((url) => fetchPublicText(url, config.ALLOW_PRIVATE_UPSTREAMS)));
  podcasts.start();
  app.addHook('onClose', async () => podcasts.stop());
  const devFolders = (config.DEV_FOLDERS ?? 'TESTS').split(',').map((c) => c.trim()).filter(Boolean);
  const sourceKnown = (source: string): boolean => SCRIPT_SOURCE.test(source) || metadata.knows(source);
  const proxyThis = (s: Station): boolean => s.proxyMode === 'proxy' || (s.proxyMode === 'auto' && (s.transformer !== 'none' || s.metadataSource !== ''));

  // ---- radio protocol (older radios, XML) ----
  app.addHook('onRequest', async (req, reply) => {
    const url = new URL(req.url, 'http://x');
    const base = baseUrl(req, config);
    // Presets and stations from the radio's original directory use long ids we don't own.
    // They, and any other request to the radio cloud we don't handle, go to the real service.
    const search = url.searchParams.get('Search');
    const foreignStation = !!search && /^\d+$/.test(search) && !(/^\d{10,19}$/.test(search) ? library.getStationByDirectoryId(search) : Number(search) >= EPISODE_ID_BASE && Number(search) < 1_000_000_000 ? library.getEpisode(Number(search) - EPISODE_ID_BASE) : library.getStation(Number(search)));
    const res = foreignStation ? null : handleXml(url.pathname, url.searchParams, {
      library,
      podcasts: library,
      favourites: (mac) => library.favouritesForRadio(mac),
      dev: library.getSetting('dev') === 'true',
      devFolders,
      url: (p) => `${base}${p}`,
      streamUrl: (s) => (proxyThis(s) ? `${base}/s/${s.id}` : s.streamUrl),
      logoUrl: (s) => (s.logoId ? `${base}/logo/${s.logoId}.png` : `${base}/media/default.png`),
      radioSeen: (mac) => {
        // a real radio id: not made of zeros (what test requests and lookups on our own behalf use)
        if (/^(?!0+$)[0-9a-f]{28,40}$/.test(mac)) library.touchRadio(mac, req.ip);
      },
    });
    if (!res) {
      if (isRadioHost(req.headers.host) && (foreignStation || url.pathname.startsWith('/vtuner/') || url.pathname.startsWith('/setupapp/'))) {
        const real = await passthrough(req.headers.host!, req.url);
        if (real) {
          req.log.info({ path: url.pathname, status: real.status }, 'answered by the real radio service');
          reply.code(real.status).header('Content-Type', real.contentType).header('Cache-Control', 'no-store');
          if (real.location) reply.header('Location', real.location);
          return reply.send(real.body);
        }
        if (foreignStation) {
          return reply.code(200).header('Content-Type', 'text/plain;charset=UTF-8').send(
            handleXml(url.pathname, new URLSearchParams({ sSearchtype: '3', Search: '0' }), { library, url: (p) => `${base}${p}`, streamUrl: (x) => x.streamUrl, logoUrl: () => '' })?.body ?? '',
          );
        }
      }
      return;
    }
    return reply
      .code(res.status)
      .header('Content-Type', res.contentType)
      .header('Cache-Control', 'no-store, no-cache, must-revalidate')
      .header('Pragma', 'no-cache')
      .send(res.body);
  });

  // Station pictures of the radio's original directory (see passthrough); cached in memory
  const assetCache = new Map<string, { type: string; data: Buffer }>();
  app.get<{ Params: { '*': string } }>('/assets/*', async (req, reply) => {
    const path = `/assets/${req.params['*']}`;
    if (!/^\/assets\/[\w./-]{1,200}$/.test(path) || path.includes('..')) return reply.code(404).send({ error: 'not found' });
    let hit = assetCache.get(path);
    if (!hit) {
      const real = await passthrough('assets.wifiradiofrontier.com', path);
      if (!real || real.status !== 200 || !real.contentType.startsWith('image/')) return reply.code(404).send({ error: 'not found' });
      hit = { type: real.contentType, data: real.body };
      if (assetCache.size >= 500) assetCache.delete(assetCache.keys().next().value!);
      assetCache.set(path, hit);
    }
    return reply.type(hit.type).header('Cache-Control', 'public, max-age=604800').send(hit.data);
  });

  app.get('/media/default.png', async (_req, reply) => reply.type('image/png').header('Cache-Control', 'public, max-age=86400').send(await getDefaultLogo()));
  app.get<{ Params: { id: string } }>('/logo/:id.png', async (req, reply) => {
    const data = /^\d+$/.test(req.params.id) ? library.getLogo(Number(req.params.id)) : null;
    if (!data) return reply.code(404).send({ error: 'unknown logo' });
    return reply.type('image/png').header('Cache-Control', 'public, max-age=604800, immutable').send(data);
  });

  // ---- stream proxy ----
  app.get<{ Params: { id: string } }>('/s/:id', async (req, reply) => {
    const station = /^\d+$/.test(req.params.id) ? library.getStation(Number(req.params.id)) : null;
    if (!station) return reply.code(404).send({ error: 'unknown station' });
    if (active >= config.MAX_STREAMS) return reply.code(503).header('Retry-After', '5').send({ error: 'too many streams' });
    try {
      await assertPublicUpstream(station.streamUrl, config.ALLOW_PRIVATE_UPSTREAMS);
    } catch (err) {
      req.log.warn({ station: station.id, err: String(err) }, 'upstream refused');
      return reply.code(502).send({ error: 'upstream not allowed' });
    }
    const wantMeta = req.headers['icy-metadata'] === '1';
    const ac = new AbortController();
    req.raw.on('close', () => ac.abort());
    active++;
    const script = SCRIPT_SOURCE.exec(station.metadataSource);
    const lease = station.metadataSource && !script ? await metadata.acquire(station.metadataSource).catch(() => null) : null;
    try {
      const up = await connectStream({
        url: station.streamUrl,
        transformer: station.transformer,
        wantMeta,
        signal: ac.signal,
        // the test and script feeds exist to see what the display does with raw text, so they are not cleaned
        ...(station.metadataSource.startsWith('test:') || script ? {} : { cleanTitle: (t: string) => toDisplayText(t, models.rulesForIp(req.ip) ?? config.DISPLAY_PROFILE ?? 'stream94i') }),
        ...(script ? { titleSource: () => scriptPage(station.titleTemplate, Date.now() / 1000, Number(script[1])) } : {}),
        ...(lease ? { titleSource: () => { const np = lease.current(); return np ? renderTitle(np, station.titleTemplate) : ''; } } : {}),
      });
      reply.hijack();
      const headers: Record<string, string> = {
        'Content-Type': up.contentType,
        'icy-name': station.name,
        'Cache-Control': 'no-store',
      };
      if (up.metaint) headers['icy-metaint'] = String(up.metaint);
      reply.raw.writeHead(200, headers);
      req.raw.on('close', () => up.close());
      await up.pump(reply.raw);
    } catch (err) {
      req.log.warn({ station: station.id, err: String(err) }, 'stream failed');
      if (!reply.sent && !reply.raw.headersSent) return reply.code(502).send({ error: 'upstream unavailable' });
    } finally {
      lease?.release();
      active--;
      if (!reply.raw.writableEnded) reply.raw.end();
    }
  });

  // ---- API ----
  app.get('/healthz', { logLevel: 'silent' }, async () => ({ status: 'ok' }));
  app.get<{ Params: { id: string } }>('/api/v1/stations/:id/now-playing', async (req, reply) => {
    const s = /^\d+$/.test(req.params.id) ? library.getStation(Number(req.params.id)) : null;
    if (!s) return reply.code(404).send({ error: 'not found' });
    if (!s.metadataSource) return reply.code(404).send({ error: 'this station has no metadata source' });
    const np = await metadata.peek(s.metadataSource);
    return np ?? reply.code(503).send({ error: 'the feed is not answering' });
  });
  app.addHook('onClose', async () => metadata.close());
  app.get('/api/v1/version', async () => ({ name: APP_NAME, version: VERSION }));
  app.get('/api/v1/stations', async () => library.listStations());
  app.get<{ Params: { id: string } }>('/api/v1/stations/:id', async (req, reply) => {
    const s = /^\d+$/.test(req.params.id) ? library.getStation(Number(req.params.id)) : null;
    return s ?? reply.code(404).send({ error: 'not found' });
  });

  const requireAdmin = (req: FastifyRequest): string | null => {
    if (!config.ADMIN_TOKEN) return 'the API is read-only: set ADMIN_TOKEN to enable changes';
    return isAdmin(req, config.ADMIN_TOKEN) ? null : 'missing or wrong token';
  };

  /** Sends 401/403 and returns false when the caller may not use admin routes. */
  const guard = (req: FastifyRequest, reply: FastifyReply): boolean => {
    const denied = requireAdmin(req);
    if (denied) void reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return denied === null;
  };

  const manager = new RadioManager(library);
  registerRadioRoutes(app, { library, manager, guard });
  app.addHook('onClose', async () => manager.closeAll());
  if (config.FSAPI_FACE_PORT) {
    const face = startFacade({
      port: config.FSAPI_FACE_PORT,
      host: '0.0.0.0',
      pin: config.FSAPI_FACE_PIN ?? '1234',
      radioId: config.FSAPI_FACE_RADIO ?? 1,
      name: () => library.getSetting('deviceName') || config.FSAPI_FACE_NAME || '',
      assetUrl: config.FSAPI_FACE_ASSET_URL,
      dmrUuid: config.UPNP_FACE_PORT ? (config.UPNP_FACE_UUID ?? rendererUuid(config.UPNP_FACE_RADIO ?? 1)) : undefined,
      manager,
      log: (m) => app.log.info(m),
    });
    app.addHook('onClose', async () => face.close());
  }
  if (config.UPNP_FACE_PORT) {
    const radioId = config.UPNP_FACE_RADIO ?? 1;
    const label = library.getRadio(radioId)?.label ?? '';
    const upnp = startUpnpFace({
      port: config.UPNP_FACE_PORT,
      host: '0.0.0.0',
      radioId,
      uuid: config.UPNP_FACE_UUID ?? rendererUuid(radioId),
      name: () => library.getSetting('deviceName') || config.UPNP_FACE_NAME || (label ? `${label}+` : 'Radioformer'),
      modePattern: new RegExp(config.UPNP_FACE_MODE ?? 'music player', 'i'),
      publicBase: config.UPNP_FACE_PUBLIC_URL,
      metadata: config.UPNP_FACE_METADATA ?? 'pass',
      manager,
      radioHost: () => library.getRadio(radioId)?.host || null,
      log: (m) => app.log.info(m),
    });
    app.addHook('onClose', async () => upnp.close());
  }

  // ---- sign-in for the web app ----
  /** The signed-in user (not the admin), from their own token or session. */
  const currentUser = (req: FastifyRequest) => {
    const id = userIdOf(req, config.ADMIN_TOKEN, { byTokenHash: (h) => library.userByTokenHash(h)?.id ?? null, tokenHashOf: (i) => library.userTokenHash(i) });
    return id === null ? null : library.getUser(id);
  };
  app.get('/api/v1/session', async (req) => {
    const user = currentUser(req);
    return { admin: isAdmin(req, config.ADMIN_TOKEN), writable: Boolean(config.ADMIN_TOKEN), user: user ? { id: user.id, name: user.name } : null };
  });
  app.post('/api/v1/login', async (req, reply) => {
    if (!config.ADMIN_TOKEN) return reply.code(403).send({ error: 'sign-in is off: set ADMIN_TOKEN' });
    const token = (req.body as { token?: unknown } | null)?.token;
    if (typeof token !== 'string') return reply.code(401).send({ error: 'wrong token' });
    if (constantTimeEqual(token, config.ADMIN_TOKEN)) {
      setSessionCookie(reply, config.ADMIN_TOKEN);
      return { admin: true, user: null };
    }
    const user = library.userByTokenHash(hashToken(token));
    if (!user) return reply.code(401).send({ error: 'wrong token' });
    setUserCookie(reply, userSessionValue(config.ADMIN_TOKEN, user.id, library.userTokenHash(user.id)!));
    return { admin: false, user: { id: user.id, name: user.name } };
  });
  app.post('/api/v1/logout', async (_req, reply) => {
    clearSessionCookie(reply);
    clearUserCookie(reply);
    return { admin: false, user: null };
  });

  // Counterparts of a station in the radio's original directory, to give it the same id
  app.get<{ Querystring: { q?: string } }>('/api/v1/directory/search', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const found = await searchDirectory(req.query.q ?? '');
    return found ?? reply.code(502).send({ error: 'the original directory did not answer' });
  });
  // ---- settings and folders ----
  const settings = () => ({ dev: library.getSetting('dev') === 'true', devFolders, deviceName: library.getSetting('deviceName') ?? '',
    // the server's own network name (mDNS); until it is set it keeps the old behaviour of following the radio's name
    serverName: library.getSetting('serverName') ?? library.getSetting('deviceName') ?? '',
  });
  app.get('/api/v1/settings', async () => settings());
  app.put('/api/v1/settings', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ dev: z.boolean().optional(), deviceName: z.string().trim().max(60).optional(), serverName: z.string().trim().max(60).optional() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues });
    if (body.data.dev !== undefined) library.setSetting('dev', String(body.data.dev));
    if (body.data.deviceName !== undefined) library.setSetting('deviceName', body.data.deviceName);
    if (body.data.serverName !== undefined) library.setSetting('serverName', body.data.serverName);
    return settings();
  });
  // ---- podcasts ----
  app.get('/api/v1/podcasts', async () => library.listPodcasts());
  app.get<{ Params: { id: string } }>('/api/v1/podcasts/:id/episodes', async (req, reply) => {
    const p = /^\d+$/.test(req.params.id) ? library.getPodcast(Number(req.params.id)) : null;
    return p ? library.listEpisodes(p.id, 100) : reply.code(404).send({ error: 'unknown podcast' });
  });
  app.post('/api/v1/podcasts', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ url: z.url({ protocol: /^https?$/ }) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'send the address of the podcast feed as url' });
    try {
      return reply.code(201).send(await podcasts.add(body.data.url));
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
  app.post('/api/v1/podcasts/import-opml', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ opml: z.string().max(2_000_000) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'send the contents of the OPML file as opml' });
    return podcasts.importOpml(body.data.opml);
  });
  app.post<{ Params: { id: string } }>('/api/v1/podcasts/:id/refresh', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const id = Number(req.params.id);
    if (!library.getPodcast(id)) return reply.code(404).send({ error: 'unknown podcast' });
    await podcasts.refresh(id);
    return library.getPodcast(id);
  });
  app.delete<{ Params: { id: string } }>('/api/v1/podcasts/:id', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return library.deletePodcast(Number(req.params.id)) ? { ok: true } : reply.code(404).send({ error: 'unknown podcast' });
  });
  /** The audio of an episode, passed on from the podcast's server (the radios cannot always follow redirects or https). Ranges are passed on, so a player can skip. */
  app.get<{ Params: { id: string } }>('/e/:id', async (req, reply) => {
    const ep = /^\d+$/.test(req.params.id) ? library.getEpisode(Number(req.params.id)) : null;
    if (!ep) return reply.code(404).send({ error: 'unknown episode' });
    const ac = new AbortController();
    req.raw.on('close', () => ac.abort());
    const range = typeof req.headers.range === 'string' ? req.headers.range : '';
    let res: Response | null = null;
    try {
      let at = ep.url;
      for (let hop = 0; hop < 5 && res === null; hop++) {
        await assertPublicUpstream(at, config.ALLOW_PRIVATE_UPSTREAMS);
        const r = await fetch(at, { redirect: 'manual', signal: ac.signal, headers: { 'User-Agent': 'Radioformer', ...(range ? { Range: range } : {}) } });
        if (r.status >= 300 && r.status < 400 && r.headers.get('location')) at = new URL(r.headers.get('location')!, at).toString();
        else res = r;
      }
    } catch (err) {
      req.log.warn({ episode: ep.id, err: String(err) }, 'episode upstream refused');
      return reply.code(502).send({ error: 'could not reach the episode' });
    }
    if (!res || !res.body || (res.status !== 200 && res.status !== 206)) return reply.code(502).send({ error: 'the podcast server did not give the episode' });
    const headers: Record<string, string> = { 'Content-Type': res.headers.get('content-type') || ep.mime, 'Accept-Ranges': res.headers.get('accept-ranges') || 'bytes', 'Cache-Control': 'no-store' };
    for (const h of ['content-length', 'content-range']) {
      const v = res.headers.get(h);
      if (v) headers[h] = v;
    }
    reply.hijack();
    reply.raw.writeHead(res.status, headers);
    const body = Readable.fromWeb(res.body as never);
    body.on('error', () => reply.raw.destroy());
    body.pipe(reply.raw);
  });

  // ---- users and their favourites ----
  app.get('/api/v1/users', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return library.listUsers();
  });
  app.post('/api/v1/users', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ name: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'send a name (1 to 40 characters)' });
    const token = newUserToken();
    const user = library.createUser(body.data.name, hashToken(token));
    if (!user) return reply.code(409).send({ error: 'that name is taken' });
    return reply.code(201).send({ ...user, token }); // the token is shown this once
  });
  app.post<{ Params: { id: string } }>('/api/v1/users/:id/token', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const id = Number(req.params.id);
    const token = newUserToken();
    return library.setUserToken(id, hashToken(token)) ? { id, token } : reply.code(404).send({ error: 'unknown user' });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/users/:id', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return library.deleteUser(Number(req.params.id)) ? { ok: true } : reply.code(404).send({ error: 'unknown user' });
  });
  /** A user's favourites can be read and changed by that user or the admin. */
  const mayUse = (req: FastifyRequest, userId: number): boolean => isAdmin(req, config.ADMIN_TOKEN) || currentUser(req)?.id === userId;
  app.get<{ Params: { id: string } }>('/api/v1/users/:id/favourites', async (req, reply) => {
    const id = Number(req.params.id);
    if (!mayUse(req, id)) return reply.code(401).send({ error: 'sign in as that user' });
    return library.getUser(id) ? library.favouriteIds(id) : reply.code(404).send({ error: 'unknown user' });
  });
  app.put<{ Params: { id: string; station: string } }>('/api/v1/users/:id/favourites/:station', async (req, reply) => {
    const id = Number(req.params.id);
    if (!mayUse(req, id)) return reply.code(401).send({ error: 'sign in as that user' });
    return library.setFavourite(id, Number(req.params.station), true) || library.favouriteIds(id).includes(Number(req.params.station)) ? library.favouriteIds(id) : reply.code(404).send({ error: 'unknown station or user' });
  });
  app.delete<{ Params: { id: string; station: string } }>('/api/v1/users/:id/favourites/:station', async (req, reply) => {
    const id = Number(req.params.id);
    if (!mayUse(req, id)) return reply.code(401).send({ error: 'sign in as that user' });
    library.setFavourite(id, Number(req.params.station), false);
    return library.favouriteIds(id);
  });
  /** Whose favourites a radio shows: `{ "userId": 2 }`, or null for nobody. */
  app.put<{ Params: { id: string } }>('/api/v1/radios/:id/user', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ userId: z.number().int().positive().nullable() }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'send userId as a number, or null' });
    if (body.data.userId !== null && !library.getUser(body.data.userId)) return reply.code(404).send({ error: 'unknown user' });
    return library.setRadioUser(Number(req.params.id), body.data.userId) ? { ok: true } : reply.code(404).send({ error: 'unknown radio' });
  });

  // ---- radio models (what is special about each kind of radio) ----
  app.get('/api/v1/models', async () => models.list());
  app.post('/api/v1/models/import', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ url: z.url({ protocol: /^https?$/ }).optional(), profile: z.unknown().optional() }).safeParse(req.body);
    if (!body.success || (body.data.url === undefined) === (body.data.profile === undefined)) return reply.code(400).send({ error: 'send either a url or the contents of a model file as profile' });
    try {
      const data = body.data.url !== undefined ? await fetchModelFile(body.data.url, config.ALLOW_PRIVATE_UPSTREAMS) : body.data.profile;
      return { added: models.add(data).map((m) => m.id), ...models.list() };
    } catch (err) {
      return reply.code(400).send({ error: (err as Error).message });
    }
  });
  app.delete<{ Params: { id: string } }>('/api/v1/models/:id', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return models.remove(req.params.id) ? models.list() : reply.code(404).send({ error: 'no imported model with that id' });
  });
  app.post('/api/v1/stations/bulk', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const values = z.array(z.string().max(100)).max(100);
    const body = z
      .object({ ids: z.array(z.number().int().positive()).min(1).max(500), field: z.enum(LIST_FIELDS), add: values.optional(), remove: values.optional(), set: values.optional() })
      .safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues });
    const { ids, field, ...edit } = body.data;
    return { changed: library.editStations(ids, field, edit) };
  });
  app.post('/api/v1/groups/rename', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ from: z.string().max(100), to: z.string().max(100) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: body.error.issues });
    const from = normalizeFolder(body.data.from);
    const to = normalizeFolder(body.data.to);
    if (!from) return reply.code(400).send({ error: 'name the group to move' });
    if (to !== from && isInside(to, from)) return reply.code(400).send({ error: 'a group cannot be moved into itself' });
    return { changed: library.renameGroup(from, to) };
  });
  app.post('/api/v1/groups/delete', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const body = z.object({ path: z.string().max(100) }).safeParse(req.body);
    if (!body.success || !normalizeFolder(body.data.path)) return reply.code(400).send({ error: 'name the group to delete' });
    return { changed: library.dissolveGroup(body.data.path) };
  });
  app.post('/api/v1/stations', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const parsed = NewStation.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues });
    if (parsed.data.metadataSource && !sourceKnown(parsed.data.metadataSource)) return reply.code(400).send({ error: 'unknown metadata source' });
    return reply.code(201).send(library.createStation(parsed.data));
  });
  app.put<{ Params: { id: string } }>('/api/v1/stations/:id', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const parsed = NewStation.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: parsed.error.issues });
    if (parsed.data.metadataSource && !sourceKnown(parsed.data.metadataSource)) return reply.code(400).send({ error: 'unknown metadata source' });
    const s = /^\d+$/.test(req.params.id) ? library.updateStation(Number(req.params.id), parsed.data) : null;
    return s ?? reply.code(404).send({ error: 'not found' });
  });
  app.delete<{ Params: { id: string } }>('/api/v1/stations/:id', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    return /^\d+$/.test(req.params.id) && library.deleteStation(Number(req.params.id)) ? reply.code(204).send() : reply.code(404).send({ error: 'not found' });
  });
  app.post<{ Params: { id: string } }>('/api/v1/stations/:id/logo', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const id = /^\d+$/.test(req.params.id) ? Number(req.params.id) : NaN;
    if (!library.getStation(id)) return reply.code(404).send({ error: 'not found' });
    const url = (req.body as { url?: unknown } | null)?.url;
    if (typeof url !== 'string') return reply.code(400).send({ error: 'body must be {"url": "<image address>"}' });
    try {
      const png = await toRadioPng(await fetchImage(url, config.ALLOW_PRIVATE_UPSTREAMS));
      const logoId = library.saveLogo(sha256(png.data), png.width, png.height, png.data, url);
      library.setStationLogo(id, logoId);
      return { logoId, url: `/logo/${logoId}.png` };
    } catch (err) {
      return reply.code(422).send({ error: `could not use that image: ${(err as Error).message}` });
    }
  });
  app.post('/api/v1/import/radioapi', async (req, reply) => {
    const denied = requireAdmin(req);
    if (denied) return reply.code(config.ADMIN_TOKEN ? 401 : 403).send({ error: denied });
    const { stations, skipped } = convertRadioApi(req.body);
    const created = stations.map((s) => library.createStation(s));
    return { imported: created.length, skipped };
  });
  app.setErrorHandler((err, _req, reply) => {
    const e = err as { statusCode?: number; message?: string };
    return reply.code(e.statusCode ?? 500).send({ error: e.statusCode && e.statusCode < 500 ? e.message : 'internal error' });
  });

  // ---- web app ----
  const webDir = resolve(config.WEB_DIR);
  if (existsSync(webDir)) {
    await app.register(fastifyStatic, { root: webDir, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'not found' });
    });
  }
  return app;
}
