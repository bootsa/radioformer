import { api } from '#lib/api.js';

class SessionStore {
	loaded = $state(false);
	admin = $state(false);
	/** The signed-in user (not the admin). */
	user = $state<{ id: number; name: string } | null>(null);
	/** False when the server has no ADMIN_TOKEN (read-only). */
	writable = $state(true);

	async load(): Promise<void> {
		try {
			const s = await api.session();
			this.admin = s.admin;
			this.user = s.user;
			this.writable = s.writable;
		} catch {
			this.admin = false;
		}
		this.loaded = true;
	}

	async signOut(): Promise<void> {
		await api.logout();
		this.admin = false;
		this.user = null;
	}
}

export const session = new SessionStore();
