import type { EqPreset, ListField, Mode, NavItem, NowPlaying, Preset, RadioInfo, RadioStatus, Station } from '@radioformer/core';

/** A station of the radio's original directory. */
export interface DirectoryStation {
	id: string;
	name: string;
	format: string;
	location: string;
	logo: string;
}

/** Settings kept on the server. */
export interface Settings {
	/** Developer mode: the dev folders show on the radio and on the stations page. */
	dev: boolean;
	/** Top-level groups that exist for development. */
	devFolders: string[];
	/** The name apps see for the radio; empty means the default. */
	deviceName: string;
	/** The server's own network name (mDNS, <name>.local). */
	serverName: string;
}

/** A radio model file (see docs/MODELS.md). */
export interface ModelInfo {
	id: string;
	name: string;
	match: string;
	notes: string;
	display: { base: string; allow: string[]; deny: string[]; replace: Record<string, string>; maxChars?: number; maxBytes?: number; textWidthEm: number; maxLines: number };
}
export interface ModelList {
	builtin: ModelInfo[];
	imported: ModelInfo[];
}

export interface Podcast {
	id: number;
	feedUrl: string;
	title: string;
	description: string;
	imageUrl: string;
	lastFetched: string;
	lastError: string;
	episodes: number;
}
export interface Episode {
	id: number;
	podcastId: number;
	title: string;
	published: number;
	duration: number;
	description: string;
	url: string;
}

export interface User {
	id: number;
	name: string;
	createdAt: string;
}

export class ApiError extends Error {
	status: number;
	constructor(message: string, status: number) {
		super(message);
		this.name = 'ApiError';
		this.status = status;
	}
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
	const res = await fetch(path, {
		credentials: 'same-origin',
		...init,
		headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers }
	});
	if (!res.ok) {
		let message = res.statusText;
		try {
			message = ((await res.json()) as { error?: string }).error ?? message;
		} catch {
			/* not JSON */
		}
		throw new ApiError(message, res.status);
	}
	return (res.status === 204 ? undefined : await res.json()) as T;
}

const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

/** Commands the Remote page can send (mirrors the server's command schema). */
export type Command =
	| { type: 'power'; on: boolean }
	| { type: 'volume'; level: number }
	| { type: 'mute'; muted: boolean }
	| { type: 'mode'; key: number }
	| { type: 'transport'; command: 'stop' | 'play' | 'pause' | 'next' | 'previous' }
	| { type: 'shuffle'; on: boolean }
	| { type: 'repeat'; mode: number }
	| { type: 'sleep'; seconds: number }
	| { type: 'eq'; preset?: number; loudness?: boolean; bass?: number; treble?: number }
	| { type: 'preset'; key: number }
	| { type: 'enter'; key: number }
	| { type: 'back' }
	| { type: 'play'; key: number }
	| { type: 'closeMenu' };

export const api = {
	session: () => request<{ admin: boolean; writable: boolean; user: { id: number; name: string } | null }>('/api/v1/session'),
	login: (token: string) => request<{ admin: boolean; user: { id: number; name: string } | null }>('/api/v1/login', post({ token })),
	logout: () => request<{ admin: boolean }>('/api/v1/logout', post({})),
	users: () => request<User[]>('/api/v1/users'),
	createUser: (name: string) => request<User & { token: string }>('/api/v1/users', post({ name })),
	newUserToken: (id: number) => request<{ id: number; token: string }>(`/api/v1/users/${id}/token`, post({})),
	deleteUser: (id: number) => request<{ ok: boolean }>(`/api/v1/users/${id}`, { method: 'DELETE' }),
	favourites: (userId: number) => request<number[]>(`/api/v1/users/${userId}/favourites`),
	setFavourite: (userId: number, stationId: number, on: boolean) => request<number[]>(`/api/v1/users/${userId}/favourites/${stationId}`, { method: on ? 'PUT' : 'DELETE' }),
	setRadioUser: (radioId: number, userId: number | null) => request<{ ok: boolean }>(`/api/v1/radios/${radioId}/user`, { method: 'PUT', body: JSON.stringify({ userId }) }),
	radios: () => request<RadioInfo[]>('/api/v1/radios'),
	updateRadio: (id: number, patch: { label?: string; host?: string; pin?: string }) =>
		request<RadioInfo>(`/api/v1/radios/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
	status: (id: number) => request<RadioStatus>(`/api/v1/radios/${id}/status`),
	modes: (id: number) => request<Mode[]>(`/api/v1/radios/${id}/modes`),
	presets: (id: number) => request<Preset[]>(`/api/v1/radios/${id}/presets`),
	eqPresets: (id: number) => request<EqPreset[]>(`/api/v1/radios/${id}/eq-presets`),
	menu: (id: number) => request<NavItem[]>(`/api/v1/radios/${id}/menu`),
	command: (id: number, cmd: Command) => request<{ ok?: boolean; menu?: NavItem[] }>(`/api/v1/radios/${id}/command`, post(cmd)),
	stations: () => request<Station[]>('/api/v1/stations'),
	createStation: (s: Omit<Station, 'id'>) => request<Station>('/api/v1/stations', post(s)),
	updateStation: (id: number, s: Omit<Station, 'id'>) => request<Station>(`/api/v1/stations/${id}`, { method: 'PUT', body: JSON.stringify(s) }),
	deleteStation: (id: number) => request<void>(`/api/v1/stations/${id}`, { method: 'DELETE' }),
	setStationLogo: (id: number, url: string) => request<{ logoId: number }>(`/api/v1/stations/${id}/logo`, post({ url })),
	settings: () => request<Settings>('/api/v1/settings'),
	podcasts: () => request<Podcast[]>('/api/v1/podcasts'),
	episodes: (id: number) => request<Episode[]>(`/api/v1/podcasts/${id}/episodes`),
	addPodcast: (url: string) => request<Podcast>('/api/v1/podcasts', { method: 'POST', body: JSON.stringify({ url }) }),
	importOpml: (opml: string) => request<{ added: string[]; failed: { feedUrl: string; error: string }[] }>('/api/v1/podcasts/import-opml', { method: 'POST', body: JSON.stringify({ opml }) }),
	refreshPodcast: (id: number) => request<Podcast>(`/api/v1/podcasts/${id}/refresh`, { method: 'POST' }),
	deletePodcast: (id: number) => request<{ ok: boolean }>(`/api/v1/podcasts/${id}`, { method: 'DELETE' }),
	models: () => request<ModelList>('/api/v1/models'),
	importModel: (b: { url: string } | { profile: unknown }) => request<ModelList & { added: string[] }>('/api/v1/models/import', { method: 'POST', body: JSON.stringify(b) }),
	deleteModel: (id: string) => request<ModelList>(`/api/v1/models/${encodeURIComponent(id)}`, { method: 'DELETE' }),
	setSettings: (s: { dev?: boolean; deviceName?: string; serverName?: string }) => request<Settings>('/api/v1/settings', { method: 'PUT', body: JSON.stringify(s) }),
	/** Adds and removes values of one list (countries, languages, locations, tags, groups) on several stations, or replaces it with `set`. */
	bulkEdit: (ids: number[], field: ListField, edit: { add?: string[]; remove?: string[]; set?: string[] }) => request<{ changed: number }>('/api/v1/stations/bulk', post({ ids, field, ...edit })),
	deleteGroup: (path: string) => request<{ changed: number }>('/api/v1/groups/delete', post({ path })),
	renameGroup: (from: string, to: string) => request<{ changed: number }>('/api/v1/groups/rename', post({ from, to })),
	directorySearch: (q: string) => request<DirectoryStation[]>(`/api/v1/directory/search?q=${encodeURIComponent(q)}`),
	nowPlaying: (stationId: number) => request<NowPlaying>(`/api/v1/stations/${stationId}/now-playing`)
};

export interface Watcher {
	close(): void;
}

/** Live status of a radio over server-sent events; reconnects by itself when the connection drops. */
export function watchRadio(id: number, on: { status: (s: RadioStatus) => void; problem: (message: string) => void }): Watcher {
	const source = new EventSource(`/api/v1/radios/${id}/events`);
	source.addEventListener('status', (e) => on.status(JSON.parse((e as MessageEvent<string>).data) as RadioStatus));
	source.addEventListener('problem', (e) => on.problem((JSON.parse((e as MessageEvent<string>).data) as { error: string }).error));
	return { close: () => source.close() };
}
