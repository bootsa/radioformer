<script lang="ts">
	import { buildFolderTree, folderName, folderParent, isInside, normalizeFolder, topFolder, type FolderNode, type Station } from '@radioformer/core';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		stations: Station[];
		/** Signed in: stations and folders can be changed. */
		admin: boolean;
		/** Top-level folders that exist for development; shown only when `showDev` is on. */
		devFolders?: string[];
		showDev?: boolean;
		/** A filter is on: only matching stations are passed in, so every folder with a match is shown open. */
		filtering?: boolean;
		onedit: (s: Station) => void;
		ondelete: (s: Station) => void;
		/** Put the stations in a folder (empty for the top, no folder). */
		onmovestations: (ids: number[], folder: string) => void;
		/** Move or rename a folder: it and everything in it get the new path. */
		onmovefolder: (from: string, to: string) => void;
		/** Delete a folder; what is in it moves up into its parent. */
		ondeletefolder: (path: string) => void;
	}
	let { stations, admin, devFolders = [], showDev = false, filtering = false, onedit, ondelete, onmovestations, onmovefolder, ondeletefolder }: Props = $props();

	/** Folders made here that nothing is in yet; they are saved once a station is moved into them. */
	let extra = $state<string[]>([]);
	let open = $state<Record<string, boolean>>({});
	let selected = $state<number[]>([]);
	/** The folder (or "" for the top) a drag is over. */
	let over = $state<string | null>(null);

	/** Values of the entries in the move lists that are not folder names. */
	const PLACEHOLDER = '__choose__';
	const NEW = '__new__';
	const TOP = '__top__';

	const hidden = (path: string) => !showDev && devFolders.includes(topFolder(path));
	const tree = $derived(buildFolderTree(stations, filtering ? [] : extra, hidden));

	/** Every folder, for the move lists: path and depth. */
	const flat = $derived.by(() => {
		const out: { path: string; depth: number }[] = [];
		const walk = (n: FolderNode, depth: number) => {
			for (const f of n.folders) {
				out.push({ path: f.path, depth });
				walk(f, depth + 1);
			}
		};
		walk(tree, 0);
		return out;
	});

	const isSelected = (id: number) => selected.includes(id);
	function toggle(id: number) {
		selected = isSelected(id) ? selected.filter((x) => x !== id) : [...selected, id];
	}
	function toggleFolder(n: FolderNode) {
		const ids = n.stations.map((s) => s.id);
		const all = ids.length > 0 && ids.every(isSelected);
		selected = all ? selected.filter((x) => !ids.includes(x)) : [...new Set([...selected, ...ids])];
	}

	function newFolder(parent: string) {
		const name = window.prompt(parent ? `Name of the new folder inside "${parent}"` : 'Name of the new folder (use / for folders inside folders)')?.trim();
		if (!name) return;
		const path = normalizeFolder(parent ? `${parent}/${name}` : name);
		if (!path) return;
		if (!extra.includes(path)) extra = [...extra, path];
		for (let p = path; p; p = folderParent(p)) open[p] = true;
	}

	function rename(path: string) {
		const name = window.prompt('New name for the folder', folderName(path))?.trim();
		if (!name || name.includes('/')) return;
		const to = normalizeFolder(folderParent(path) ? `${folderParent(path)}/${name}` : name);
		if (to && to !== path) onmovefolder(path, to);
	}

	function removeFolder(n: FolderNode) {
		if (n.total === 0) {
			// nothing is saved for an empty folder: it only disappears from this page
			extra = extra.filter((p) => !isInside(p, n.path));
			if (!stations.some((s) => isInside(s.collection, n.path))) return;
		}
		const where = folderParent(n.path) ? `"${folderParent(n.path)}"` : 'the top level';
		const what = n.total === 0 ? '' : ` Its ${n.total} ${n.total === 1 ? 'station' : 'stations'} (and any folders inside it) will move up into ${where}; no station is deleted.`;
		if (window.confirm(`Delete the folder "${n.path}"?${what}`)) ondeletefolder(n.path);
	}

	function moveSelected(folder: string) {
		if (selected.length === 0) return;
		onmovestations(selected, folder);
		selected = [];
		if (folder) open[folder] = true;
	}

	function chooseTarget(e: Event & { currentTarget: HTMLSelectElement }, ids: () => number[]) {
		const v = e.currentTarget.value;
		e.currentTarget.value = PLACEHOLDER;
		if (v === PLACEHOLDER) return;
		if (v === NEW) {
			const name = window.prompt('Name of the new folder (use / for folders inside folders)')?.trim();
			if (name) {
				const path = normalizeFolder(name);
				onmovestations(ids(), path);
				selected = [];
				open[path] = true;
			}
		} else {
			onmovestations(ids(), v === TOP ? '' : v);
			selected = [];
			if (v !== TOP) open[v] = true;
		}
	}

	type Payload = { kind: 'stations'; ids: number[] } | { kind: 'folder'; path: string };
	function startDrag(e: DragEvent, payload: Payload) {
		e.dataTransfer?.setData('text/plain', JSON.stringify(payload));
		if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
	}
	function drop(e: DragEvent, folder: string) {
		e.preventDefault();
		e.stopPropagation();
		over = null;
		let p: Payload | null = null;
		try {
			p = JSON.parse(e.dataTransfer?.getData('text/plain') ?? '') as Payload;
		} catch {
			return;
		}
		if (p.kind === 'stations') {
			onmovestations(p.ids, folder);
			selected = [];
		} else if (p.kind === 'folder') {
			// a folder cannot go inside itself, and dropping it where it already is changes nothing
			if (folder !== p.path && !isInside(folder, p.path) && folderParent(p.path) !== folder) onmovefolder(p.path, normalizeFolder(folder ? `${folder}/${folderName(p.path)}` : folderName(p.path)));
		}
		if (folder) open[folder] = true;
	}
	function dragOver(e: DragEvent, folder: string) {
		if (!admin) return;
		e.preventDefault();
		e.stopPropagation();
		over = folder;
	}
	function stationDragStart(e: DragEvent, s: Station) {
		startDrag(e, { kind: 'stations', ids: isSelected(s.id) ? selected : [s.id] });
	}
</script>

{#snippet moveList(ids: () => number[], current: string)}
	<select class="border-input bg-background h-8 rounded-md border px-1 text-sm" aria-label="Move to another folder" onchange={(e) => chooseTarget(e, ids)}>
		<option value={PLACEHOLDER}>Move to…</option>
		{#each flat.filter((f) => f.path !== current) as f (f.path)}
			<option value={f.path}>{'  '.repeat(f.depth)}{folderName(f.path)}</option>
		{/each}
		{#if current !== ''}<option value={TOP}>Top level (no folder)</option>{/if}
		<option value={NEW}>New folder…</option>
	</select>
{/snippet}

{#snippet stationRow(s: Station)}
	<li class="flex flex-wrap items-center gap-3 p-3" draggable={admin} ondragstart={(e) => stationDragStart(e, s)}>
		{#if admin}
			<input type="checkbox" class="size-4" checked={isSelected(s.id)} onchange={() => toggle(s.id)} aria-label={`Select ${s.name}`} />
		{/if}
		<img src={s.logoId ? `/logo/${s.logoId}.png` : '/media/default.png'} alt="" class="size-10 rounded" loading="lazy" draggable="false" />
		<div class="min-w-0 flex-1">
			<div class="font-medium">{s.name}</div>
			<div class="text-muted-foreground text-xs">{[s.directoryId ? 'has an original-directory id' : '', s.metadataSource].filter(Boolean).join(' · ') || ' '}</div>
		</div>
		{#if admin}
			{@render moveList(() => (isSelected(s.id) ? selected : [s.id]), s.collection)}
			<Button variant="outline" size="sm" onclick={() => onedit(s)}>Edit</Button>
			<Button variant="ghost" size="sm" onclick={() => ondelete(s)}>Delete</Button>
		{/if}
	</li>
{/snippet}

{#snippet folder(n: FolderNode)}
	<details
		class={`rounded-md border ${over === n.path ? 'border-primary bg-muted/50' : ''}`}
		open={filtering ? true : open[n.path]}
		ontoggle={(e) => {
			if (!filtering) open[n.path] = (e.currentTarget as HTMLDetailsElement).open;
		}}
		ondragover={(e) => dragOver(e, n.path)}
		ondragleave={() => {
			if (over === n.path) over = null;
		}}
		ondrop={(e) => admin && drop(e, n.path)}
	>
		<summary class="flex flex-wrap items-center gap-2 p-3 select-none" draggable={admin} ondragstart={(e) => startDrag(e, { kind: 'folder', path: n.path })}>
			{#if admin && n.stations.length > 0}
				<input
					type="checkbox"
					class="size-4"
					checked={n.stations.every((s) => isSelected(s.id))}
					onclick={(e) => e.stopPropagation()}
					onchange={() => toggleFolder(n)}
					aria-label={`Select the stations in ${n.name}`}
				/>
			{/if}
			<span class="cursor-pointer font-medium">{n.name}</span>
			<span class="text-muted-foreground text-xs">{n.total} {n.total === 1 ? 'station' : 'stations'}{n.folders.length ? `, ${n.folders.length} ${n.folders.length === 1 ? 'folder' : 'folders'}` : ''}</span>
			{#if admin}
				<span class="ml-auto flex gap-1" role="toolbar" aria-label={`Actions for ${n.name}`}>
					<Button type="button" size="icon-xs" variant="ghost" title="New folder inside" aria-label={`New folder inside ${n.name}`} onclick={(e: MouseEvent) => { e.preventDefault(); newFolder(n.path); }}><FolderPlusIcon /></Button>
					<Button type="button" size="icon-xs" variant="ghost" title="Rename" aria-label={`Rename ${n.name}`} onclick={(e: MouseEvent) => { e.preventDefault(); rename(n.path); }}><PencilIcon /></Button>
					<Button type="button" size="icon-xs" variant="ghost" title="Delete the folder (its stations move up one level)" aria-label={`Delete ${n.name}`} onclick={(e: MouseEvent) => { e.preventDefault(); removeFolder(n); }}><Trash2Icon /></Button>
				</span>
			{/if}
		</summary>
		<div class="border-t p-2">
			{#if n.folders.length === 0 && n.stations.length === 0}
				<p class="text-muted-foreground px-1 pb-1 text-sm">Empty. Drag stations here.</p>
			{/if}
			{#if n.folders.length > 0}
				<div class="mb-2 flex flex-col gap-2">
					{#each n.folders as f (f.path)}
						{@render folder(f)}
					{/each}
				</div>
			{/if}
			{#if n.stations.length > 0}
				<ul class="divide-y rounded-md border">
					{#each n.stations as s (s.id)}
						{@render stationRow(s)}
					{/each}
				</ul>
			{/if}
		</div>
	</details>
{/snippet}

{#if admin}
	<div class="mb-3 flex flex-wrap items-center gap-2">
		<Button type="button" size="sm" variant="outline" onclick={() => newFolder('')}>New folder</Button>
		<span class="text-muted-foreground text-xs">Tick stations or drag them (or whole folders) onto a folder. Drop on "Top level" to take something out of its folder.</span>
	</div>
	{#if selected.length > 0}
		<div class="bg-muted sticky top-0 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-md border p-2" role="status">
			<span class="text-sm font-medium">{selected.length} selected</span>
			{@render moveList(() => selected, PLACEHOLDER)}
			<Button type="button" size="sm" variant="ghost" onclick={() => (selected = [])}>Clear</Button>
		</div>
	{/if}
{/if}

<div class="flex flex-col gap-2">
	<div
		class={`rounded-md border border-dashed p-3 text-sm ${over === '' ? 'border-primary bg-muted/50' : 'text-muted-foreground'}`}
		role="group"
		aria-label="Top level"
		ondragover={(e) => dragOver(e, '')}
		ondragleave={() => {
			if (over === '') over = null;
		}}
		ondrop={(e) => admin && drop(e, '')}
	>
		Top level of the station list {tree.stations.length === 0 ? '(no loose stations)' : `(${tree.stations.length} not in a folder)`}
	</div>
	{#if tree.stations.length > 0}
		<ul class="divide-y rounded-md border">
			{#each tree.stations as s (s.id)}
				{@render stationRow(s)}
			{/each}
		</ul>
	{/if}
	{#each tree.folders as f (f.path)}
		{@render folder(f)}
	{/each}
</div>
