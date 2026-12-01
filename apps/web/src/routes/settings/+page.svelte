<script lang="ts">
	import { hostnameFor } from '@radioformer/core';
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type ModelList, type Settings, type User } from '#lib/api.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { session } from '#lib/stores/session.svelte.js';

	let settings = $state<Settings | null>(null);
	let name = $state('');
	let host = $state('');
	let busy = $state(false);
	let models = $state<ModelList | null>(null);
	let modelUrl = $state('');
	let users = $state<User[]>([]);
	let radios = $state<{ id: number; label: string; mac: string; userId?: number | null }[]>([]);
	let newUser = $state('');
	/** A token is shown once, right after it is made. */
	let shownToken = $state<{ name: string; token: string } | null>(null);

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

	$effect(() => {
		api.settings().then((s) => {
			settings = s;
			name = s.deviceName;
			host = s.serverName;
		}).catch((e: unknown) => toast.error(message(e)));
	});

	$effect(() => {
		api.models().then((m) => (models = m)).catch((e: unknown) => toast.error(message(e)));
	});

	async function loadUsers() {
		if (!session.admin) return;
		try {
			users = await api.users();
			radios = (await api.radios()) as typeof radios;
		} catch (e) {
			toast.error(message(e));
		}
	}
	$effect(() => {
		if (session.admin) void loadUsers();
	});

	async function addUser(e: SubmitEvent) {
		e.preventDefault();
		try {
			const u = await api.createUser(newUser.trim());
			shownToken = { name: u.name, token: u.token };
			newUser = '';
			await loadUsers();
		} catch (err) {
			toast.error(message(err));
		}
	}
	async function resetToken(u: User) {
		if (!confirm(`Make a new token for ${u.name}? Their old token and sign-ins stop working.`)) return;
		try {
			shownToken = { name: u.name, token: (await api.newUserToken(u.id)).token };
		} catch (err) {
			toast.error(message(err));
		}
	}
	async function removeUser(u: User) {
		if (!confirm(`Remove ${u.name} and their favourites?`)) return;
		try {
			await api.deleteUser(u.id);
			await loadUsers();
		} catch (err) {
			toast.error(message(err));
		}
	}
	async function assign(radioId: number, value: string) {
		try {
			await api.setRadioUser(radioId, value === '' ? null : Number(value));
			await loadUsers();
		} catch (err) {
			toast.error(message(err));
		}
	}

	async function importModel(body: { url: string } | { profile: unknown }) {
		busy = true;
		try {
			const r = await api.importModel(body);
			models = r;
			modelUrl = '';
			toast.success(`Imported: ${r.added.join(', ')}`);
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function modelFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		try {
			await importModel({ profile: JSON.parse(await file.text()) });
		} catch {
			toast.error('That file is not valid JSON');
		}
	}

	async function removeModel(id: string) {
		try {
			models = await api.deleteModel(id);
		} catch (err) {
			toast.error(message(err));
		}
	}

	async function saveName(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			settings = await api.setSettings({ deviceName: name.trim() });
			name = settings.deviceName;
			toast.success(name ? `The radio is now called "${name}"` : 'The default name is used again');
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function saveHost(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			settings = await api.setSettings({ serverName: host.trim() });
			host = settings.serverName;
			toast.success('The server name is saved');
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function setDev(on: boolean) {
		try {
			settings = await api.setSettings({ dev: on });
			toast.success(on ? 'Developer mode is on: the radio now shows the dev groups' : 'Developer mode is off');
		} catch (err) {
			toast.error(message(err));
		}
	}
</script>

<h1 class="mb-4 text-2xl font-semibold">Settings</h1>

{#if !session.admin}
	<p class="mb-4 text-sm text-muted-foreground">Sign in to change settings.</p>
{/if}

{#if settings === null}
	<Skeleton class="h-32 w-full" />
{:else}
	<div class="flex max-w-2xl flex-col gap-4">
		<Card.Root>
			<Card.Header>
				<Card.Title>Name of the radio</Card.Title>
				<Card.Description>The name apps see when they look for the radio: Home Assistant, UNDOK, Music Assistant and other players. Leave it empty to use the radio's own name with a "+".</Card.Description>
			</Card.Header>
			<Card.Content>
				<form class="flex flex-wrap items-end gap-2" onsubmit={saveName}>
					<div class="min-w-48 flex-1">
						<Label for="device-name">Name</Label>
						<Input id="device-name" maxlength={60} placeholder="Prancehall" disabled={!session.admin} bind:value={name} />
					</div>
					<Button type="submit" disabled={!session.admin || busy || name.trim() === settings.deviceName}>Save</Button>
				</form>
				<p class="text-muted-foreground mt-2 text-xs">
					The new name is used the next time an app asks for it. Apps that already know the radio may keep the old name until they reconnect or are restarted, and Home Assistant may show it as a new name.
				</p>
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header>
				<Card.Title>Name of this server</Card.Title>
				<Card.Description>The address of this web page on your network, announced by mDNS so no router entry is needed. It belongs to the server, not to a radio, so renaming the radio above does not change it.</Card.Description>
			</Card.Header>
			<Card.Content>
				<form class="flex flex-wrap items-end gap-2" onsubmit={saveHost}>
					<div class="min-w-48 flex-1">
						<Label for="server-name">Name</Label>
						<Input id="server-name" maxlength={60} placeholder="radioformer" disabled={!session.admin} bind:value={host} />
					</div>
					<Button type="submit" disabled={!session.admin || busy || host.trim() === settings.serverName}>Save</Button>
				</form>
				{#if settings.serverName && hostnameFor(settings.serverName)}
					<p class="mt-2 text-sm">Reachable as <code>http://{hostnameFor(settings.serverName)}.local/</code></p>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header>
				<Card.Title>Radio models</Card.Title>
				<Card.Description>What is special about a kind of radio: which characters its display draws and how much of a title it shows. A radio gets the model whose pattern matches its name. Import a model file (JSON) from your computer or from a web address.</Card.Description>
			</Card.Header>
			<Card.Content>
				{#if models}
					<ul class="mb-3 flex flex-col gap-1 text-sm">
						{#each models.imported as m (m.id)}
							<li class="flex items-center justify-between gap-2">
								<span>{m.name} <span class="text-muted-foreground">(matches "{m.match}")</span></span>
								<Button variant="outline" size="sm" disabled={!session.admin} onclick={() => removeModel(m.id)}>Remove</Button>
							</li>
						{/each}
						{#each models.builtin as m (m.id)}
							<li>{m.name} <span class="text-muted-foreground">(built in, matches "{m.match}")</span></li>
						{/each}
					</ul>
				{/if}
				<div class="flex flex-wrap items-end gap-2">
					<div class="min-w-48 flex-1">
						<Label for="model-url">From a web address</Label>
						<Input id="model-url" type="url" placeholder="https://example.org/my-radio.json" disabled={!session.admin} bind:value={modelUrl} />
					</div>
					<Button disabled={!session.admin || busy || !modelUrl.trim()} onclick={() => importModel({ url: modelUrl.trim() })}>Import</Button>
				</div>
				<div class="mt-3">
					<Label for="model-file">Or from a file</Label>
					<Input id="model-file" type="file" accept=".json,application/json" disabled={!session.admin || busy} onchange={modelFile} />
				</div>
			</Card.Content>
		</Card.Root>

		{#if session.admin}
			<Card.Root>
				<Card.Header>
					<Card.Title>Users</Card.Title>
					<Card.Description>Each person gets a token to sign in with. They keep their own favourites, and a radio can belong to a user so that it shows their favourites. Only the admin token changes stations and settings.</Card.Description>
				</Card.Header>
				<Card.Content>
					{#if shownToken}
						<div class="bg-muted mb-3 rounded-md p-3 text-sm">
							Token for <strong>{shownToken.name}</strong> (shown only now, copy it): <code class="break-all">{shownToken.token}</code>
							<div class="mt-2"><Button variant="outline" size="sm" onclick={() => (shownToken = null)}>Done</Button></div>
						</div>
					{/if}
					<ul class="mb-3 flex flex-col gap-1 text-sm">
						{#each users as u (u.id)}
							<li class="flex items-center justify-between gap-2">
								<span>{u.name}</span>
								<span class="flex gap-1">
									<Button variant="outline" size="sm" onclick={() => resetToken(u)}>New token</Button>
									<Button variant="outline" size="sm" onclick={() => removeUser(u)}>Remove</Button>
								</span>
							</li>
						{/each}
						{#if users.length === 0}<li class="text-muted-foreground">No users yet.</li>{/if}
					</ul>
					<form class="flex flex-wrap items-end gap-2" onsubmit={addUser}>
						<div class="min-w-48 flex-1">
							<Label for="new-user">New user</Label>
							<Input id="new-user" maxlength={40} placeholder="Name" bind:value={newUser} />
						</div>
						<Button type="submit" disabled={!newUser.trim()}>Add</Button>
					</form>
					{#if radios.length > 0}
						<h3 class="mt-4 mb-1 text-sm font-medium">Whose radio is it?</h3>
						<ul class="flex flex-col gap-1 text-sm">
							{#each radios as r (r.id)}
								<li class="flex items-center justify-between gap-2">
									<span>{r.label || `Radio ${r.id}`}</span>
									<select class="border-input bg-background h-8 rounded-md border px-2 text-sm" value={r.userId ?? ''} onchange={(e) => assign(r.id, e.currentTarget.value)}>
										<option value="">Nobody</option>
										{#each users as u (u.id)}<option value={u.id}>{u.name}</option>{/each}
									</select>
								</li>
							{/each}
						</ul>
					{/if}
				</Card.Content>
			</Card.Root>
		{/if}

		<Card.Root>
			<Card.Header>
				<Card.Title>Developer mode</Card.Title>
				<Card.Description>Shows the groups used for development ({settings.devFolders.join(', ') || 'none'}) on the stations page and on the radio.</Card.Description>
			</Card.Header>
			<Card.Content>
				<label class="flex items-start gap-2 text-sm">
					<input type="checkbox" class="mt-0.5 size-4" checked={settings.dev} disabled={!session.admin} onchange={(e) => setDev(e.currentTarget.checked)} />
					<span>
						Developer mode
						<span class="text-muted-foreground block text-xs">
							On the radio, "Station list" then opens onto "Radio stations" next to the development groups; off, it opens straight onto your groups. Opening the stations page with <code>?dev</code> shows them there only.
						</span>
					</span>
				</label>
			</Card.Content>
		</Card.Root>
	</div>
{/if}
