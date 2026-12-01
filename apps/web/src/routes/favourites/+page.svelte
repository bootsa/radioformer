<script lang="ts">
	import type { Station } from '@radioformer/core';
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type User } from '#lib/api.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import { session } from '#lib/stores/session.svelte.js';

	let stations = $state<Station[] | null>(null);
	let users = $state<User[]>([]);
	let userId = $state<number | null>(null);
	let chosen = $state<Set<number>>(new Set());
	let filter = $state('');

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

	$effect(() => {
		api.stations().then((s) => (stations = s)).catch((e: unknown) => toast.error(message(e)));
	});
	$effect(() => {
		if (!session.loaded) return;
		if (session.user) userId = session.user.id;
		else if (session.admin) api.users().then((u) => { users = u; userId ??= u[0]?.id ?? null; }).catch((e: unknown) => toast.error(message(e)));
	});
	$effect(() => {
		const id = userId;
		if (id === null) return;
		api.favourites(id).then((ids) => (chosen = new Set(ids))).catch((e: unknown) => toast.error(message(e)));
	});

	async function toggle(s: Station) {
		if (userId === null) return;
		const on = !chosen.has(s.id);
		try {
			chosen = new Set(await api.setFavourite(userId, s.id, on));
		} catch (e) {
			toast.error(message(e));
		}
	}

	const shown = $derived((stations ?? []).filter((s) => s.name.toLowerCase().includes(filter.toLowerCase())));
</script>

<h1 class="mb-1 text-2xl font-semibold">Favourites</h1>
<p class="text-muted-foreground mb-4 text-sm">Tick the stations to keep as favourites. A radio that belongs to a user (Settings, Users) shows that user's favourites in a "Favourites" folder.</p>

{#if !session.loaded}
	<Skeleton class="h-24 w-full" />
{:else if !session.user && !session.admin}
	<p class="text-sm">Sign in with your token to keep favourites. <a class="underline" href="/login">Sign in</a></p>
{:else if session.admin && !session.user && users.length === 0}
	<p class="text-sm">Create a user in Settings first: favourites belong to a user.</p>
{:else}
	<div class="mb-3 flex flex-wrap items-end gap-3">
		{#if session.admin && !session.user}
			<div>
				<Label for="who">User</Label>
				<select id="who" class="border-input bg-background h-9 rounded-md border px-2 text-sm" bind:value={userId}>
					{#each users as u (u.id)}<option value={u.id}>{u.name}</option>{/each}
				</select>
			</div>
		{/if}
		<div class="min-w-48 flex-1">
			<Label for="find">Find a station</Label>
			<Input id="find" bind:value={filter} placeholder="Name" />
		</div>
	</div>
	{#if stations === null}
		<Skeleton class="h-40 w-full" />
	{:else}
		<ul class="flex flex-col divide-y rounded-md border">
			{#each shown as s (s.id)}
				<li>
					<label class="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
						<input type="checkbox" checked={chosen.has(s.id)} onchange={() => toggle(s)} />
						<span>{s.name}</span>
						<span class="text-muted-foreground text-xs">{s.groups[0] ?? ''}</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}
{/if}
