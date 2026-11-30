<script lang="ts">
	import { DIM_LABEL, GROUP_DIMS, isFiltering, matchesFilter, NO_FILTER, type GroupDim, type ListField, type RadioInfo, type Station } from '@radioformer/core';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '#lib/api.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import StationEditor, { type StationBody } from '#lib/components/app/StationEditor.svelte';
	import StationFilters from '#lib/components/app/StationFilters.svelte';
	import StationList, { type SortBy } from '#lib/components/app/StationList.svelte';
	import { session } from '#lib/stores/session.svelte.js';

	let stations = $state<Station[] | null>(null);
	let radios = $state<RadioInfo[]>([]);
	let filter = $state({ ...NO_FILTER });
	const filtering = $derived(isFiltering(filter));
	const shown = $derived(!stations ? [] : filtering ? stations.filter((s) => matchesFilter(s, filter)) : stations);

	// how the list is arranged
	let level1 = $state<GroupDim | ''>('group');
	let level2 = $state<GroupDim | ''>('');
	let sortBy = $state<SortBy>('name');
	let descending = $state(false);
	const dims = $derived([level1, level2].filter((d, i, all): d is GroupDim => d !== '' && all.indexOf(d) === i));

	let selected = $state<number[]>([]);
	/** The station in the editor; `'new'` for a blank one. */
	let editing = $state<Station | 'new' | null>(null);
	let busy = $state(false);

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');

	async function load() {
		try {
			stations = await api.stations();
			if (editing && editing !== 'new') editing = stations.find((s) => s.id === (editing as Station).id) ?? null;
		} catch (e) {
			toast.error(message(e));
		}
	}
	$effect(() => {
		void load();
		api.radios().then((r) => (radios = r)).catch(() => {});
	});

	async function save(body: StationBody, id: number | null) {
		busy = true;
		try {
			if (id === null) await api.createStation(body);
			else await api.updateStation(id, body);
			toast.success('Saved');
			editing = null;
			await load();
		} catch (err) {
			toast.error(message(err));
		} finally {
			busy = false;
		}
	}

	async function remove(s: Station) {
		if (!confirm(`Delete "${s.name}"? Presets on the radio that use it will stop playing.`)) return;
		try {
			await api.deleteStation(s.id);
			if (editing && editing !== 'new' && editing.id === s.id) editing = null;
			selected = selected.filter((x) => x !== s.id);
			await load();
		} catch (e) {
			toast.error(message(e));
		}
	}

	async function bulk(ids: number[], field: ListField, edit: { add?: string[]; remove?: string[]; set?: string[] }) {
		try {
			const { changed } = await api.bulkEdit(ids, field, edit);
			toast.success(changed === 0 ? 'Nothing to change' : `${changed} ${changed === 1 ? 'station' : 'stations'} changed`);
			await load();
		} catch (e) {
			toast.error(message(e));
		}
	}

	async function renameGroup(from: string, to: string) {
		try {
			const { changed } = await api.renameGroup(from, to);
			toast.success(`Group "${from}" is now "${to}" (${changed} ${changed === 1 ? 'station' : 'stations'} changed)`);
			await load();
		} catch (e) {
			toast.error(message(e));
		}
	}

	async function deleteGroup(path: string) {
		try {
			const { changed } = await api.deleteGroup(path);
			toast.success(`Group "${path}" deleted (${changed} ${changed === 1 ? 'station' : 'stations'} left it)`);
			await load();
		} catch (e) {
			toast.error(message(e));
		}
	}

	// ---- bulk edits of the ticked stations ----
	let bulkField = $state<ListField>('tags');
	let bulkValue = $state('');
	const FIELDS: [ListField, string][] = [
		['groups', 'Group'],
		['countries', 'Country'],
		['languages', 'Language'],
		['tags', 'Tag'],
		['locations', 'Location']
	];
	async function applyBulk(mode: 'add' | 'remove' | 'set') {
		const values = bulkValue.split(bulkField === 'locations' ? ';' : ',').map((v) => v.trim()).filter(Boolean);
		if (values.length === 0 && mode !== 'set') return toast.error('Type the value first');
		await bulk(selected, bulkField, { [mode]: values });
		bulkValue = '';
	}

	// ---- developer mode ----
	let dev = $state(false);
	let devFolders = $state<string[]>([]);
	const devFromAddress = typeof window !== 'undefined' && (() => {
		const v = new URLSearchParams(window.location.search).get('dev');
		return v !== null && v !== 'false' && v !== '0';
	})();
	$effect(() => {
		api.settings().then((r) => {
			dev = r.dev;
			devFolders = r.devFolders;
		}).catch(() => {});
	});
	async function setDev(on: boolean) {
		try {
			dev = (await api.setSettings({ dev: on })).dev;
			toast.success(on ? 'Developer mode is on: the radio now shows the dev groups' : 'Developer mode is off');
		} catch (e) {
			toast.error(message(e));
		}
	}

	const selectClass = 'border-input bg-background h-9 rounded-md border px-2 text-sm';
	const editingId = $derived(editing && editing !== 'new' ? editing.id : null);
</script>

<div class="mb-4 flex items-center gap-3">
	<h1 class="text-2xl font-semibold">Stations</h1>
	<div class="flex-1"></div>
	{#if session.admin}<Button onclick={() => (editing = 'new')}>Add station</Button>{/if}
</div>

{#if !session.admin}
	<p class="mb-4 text-sm text-muted-foreground">Sign in to change stations.</p>
{:else}
	<label class="mb-4 flex items-start gap-2 text-sm">
		<input type="checkbox" class="mt-0.5 size-4" checked={dev} onchange={(e) => setDev(e.currentTarget.checked)} />
		<span>
			Developer mode
			<span class="text-muted-foreground block text-xs">
				Shows the groups for development ({devFolders.join(', ') || 'none'}) here and on the radio, where "Station list" then opens onto "Radio stations" next to them. Opening this page with <code>?dev</code> shows them here only.
			</span>
		</span>
	</label>
{/if}

<div class="grid gap-4 {editing ? 'lg:grid-cols-[minmax(0,1fr)_28rem]' : ''}">
	<div class="min-w-0">
		{#if stations === null}
			<Skeleton class="h-32 w-full" />
		{:else}
			<div class="mb-3 flex flex-wrap items-center gap-2 rounded-md border p-3" role="group" aria-label="How the list is arranged">
				<label class="flex items-center gap-1 text-sm">Group by
					<select class={selectClass} bind:value={level1} aria-label="First level of grouping">
						<option value="">Nothing (flat list)</option>
						{#each GROUP_DIMS as d (d)}<option value={d}>{DIM_LABEL[d]}</option>{/each}
					</select>
				</label>
				{#if level1}
					<label class="flex items-center gap-1 text-sm">then
						<select class={selectClass} bind:value={level2} aria-label="Second level of grouping">
							<option value="">Nothing</option>
							{#each GROUP_DIMS.filter((d) => d !== level1) as d (d)}<option value={d}>{DIM_LABEL[d]}</option>{/each}
						</select>
					</label>
				{/if}
				<label class="ml-auto flex items-center gap-1 text-sm">Sort by
					<select class={selectClass} bind:value={sortBy} aria-label="Sort stations by">
						<option value="name">Name</option>
						<option value="country">Country</option>
						<option value="language">Language</option>
						<option value="location">Location</option>
						<option value="newest">Newest added</option>
					</select>
				</label>
				<Button type="button" size="sm" variant="outline" aria-pressed={descending} onclick={() => (descending = !descending)}>{descending ? '↓ Descending' : '↑ Ascending'}</Button>
			</div>

			<StationFilters {stations} bind:filter matching={shown.length} />

			{#if session.admin && selected.length > 0}
				<div class="bg-muted sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-md border p-2" role="status">
					<span class="text-sm font-medium">{selected.length} selected</span>
					<select class={selectClass} bind:value={bulkField} aria-label="What to change">
						{#each FIELDS as [f, label] (f)}<option value={f}>{label}</option>{/each}
					</select>
					<Input class="max-w-48 min-w-32 flex-1" placeholder={bulkField === 'locations' ? 'place; place' : 'value, value'} aria-label="Values" bind:value={bulkValue} />
					<Button type="button" size="sm" onclick={() => applyBulk('add')}>Add</Button>
					<Button type="button" size="sm" variant="outline" onclick={() => applyBulk('remove')}>Remove</Button>
					<Button type="button" size="sm" variant="outline" title="Replace everything in this list with the value (empty clears it)" onclick={() => applyBulk('set')}>Set</Button>
					<Button type="button" size="sm" variant="ghost" onclick={() => (selected = [])}>Clear</Button>
				</div>
			{/if}

			{#if filtering && shown.length === 0}
				<p class="text-muted-foreground mb-3 text-sm">No station matches this filter.</p>
			{/if}
			<StationList
				stations={shown}
				{dims}
				{sortBy}
				{descending}
				{filtering}
				admin={session.admin}
				{devFolders}
				showDev={dev || devFromAddress}
				bind:selected
				{editingId}
				onedit={(s) => (editing = s)}
				ondelete={remove}
				onbulk={bulk}
				onrenamegroup={renameGroup}
				ondeletegroup={deleteGroup}
			/>
		{/if}
	</div>

	{#if editing && stations}
		<aside class="min-w-0 lg:sticky lg:top-4 lg:self-start" aria-label="Station editor">
			{#key editing === 'new' ? 'new' : editing.id}
				<StationEditor station={editing === 'new' ? null : editing} {stations} {radios} {busy} onsave={save} oncancel={() => (editing = null)} />
			{/key}
		</aside>
	{/if}
</div>
