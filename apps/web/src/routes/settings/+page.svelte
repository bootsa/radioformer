<script lang="ts">
	import { hostnameFor } from '@radioformer/core';
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type Settings } from '#lib/api.js';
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

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

	$effect(() => {
		api.settings().then((s) => {
			settings = s;
			name = s.deviceName;
			host = s.serverName;
		}).catch((e: unknown) => toast.error(message(e)));
	});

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
