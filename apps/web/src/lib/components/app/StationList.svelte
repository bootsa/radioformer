<script lang="ts" module>
	export type SortBy = 'name' | 'country' | 'language' | 'location' | 'newest';
</script>

<script lang="ts">
	import { buildGroupTree, folderName, folderParent, isInside, normalizeFolder, topFolder, valuesOf, valueLabel, type GroupDim, type GroupNode, type ListField, type Station } from '@radioformer/core';
	import FolderPlusIcon from '@lucide/svelte/icons/folder-plus';
	import PencilIcon from '@lucide/svelte/icons/pencil';
	import Trash2Icon from '@lucide/svelte/icons/trash-2';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		stations: Station[];
		/** The levels to group by: [] is a flat list, ['country', 'group'] is country > group > stations. */
		dims: GroupDim[];
		sortBy?: SortBy;
		descending?: boolean;
		/** Signed in: stations can be selected, dragged and changed. */
		admin: boolean;
		devFolders?: string[];
		showDev?: boolean;
		/** A filter is on: every group with a match is shown open. */
		filtering?: boolean;
		/** The ids of the stations ticked. */
		selected: number[];
		/** The station open in the editor. */
		editingId?: number | null;
		onedit: (s: Station) => void;
		ondelete: (s: Station) => void;
		/** Add and remove values of one list on stations (what a drop does). */
		onbulk: (ids: number[], field: ListField, edit: { add?: string[]; remove?: string[] }) => void;
		onrenamegroup: (from: string, to: string) => void;
		ondeletegroup: (path: string) => void;
	}
	let { stations, dims, sortBy = 'name', descending = false, admin, devFolders = [], showDev = false, filtering = false, selected = $bindable(), editingId = null, onedit, ondelete, onbulk, onrenamegroup, ondeletegroup }: Props = $props();

	const FIELD: Record<GroupDim, ListField> = { group: 'groups', country: 'countries', language: 'languages', tag: 'tags', location: 'locations' };

	/** Groups made here that no station is in yet; they are saved once a station is added to them. */
	let extra = $state<string[]>([]);
	let open = $state<Record<string, boolean>>({});
	/** The key of the group a drag is over; "" is the top. */
	let over = $state<string | null>(null);

	const isDevStation = (s: Station) => s.groups.some((g) => devFolders.includes(topFolder(normalizeFolder(g))));
	const visible = $derived(showDev ? stations : stations.filter((s) => !isDevStation(s)));
	const tree = $derived(buildGroupTree(visible, dims, filtering ? [] : extra));

	const key = (s: Station): string | number => {
		switch (sortBy) {
			case 'country':
				return s.countries[0] ?? '￿';
			case 'language':
				return s.languages[0] ?? '￿';
			case 'location':
				return s.locations[0] ?? '￿';
			case 'newest':
				return s.id;
			default:
				return s.name;
		}
	};
	function sorted(list: Station[]): Station[] {
		const out = [...list].sort((a, b) => {
			const x = key(a);
			const y = key(b);
			const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true });
			return c !== 0 ? c : a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
		});
		return descending ? out.reverse() : out;
	}

	const isSelected = (id: number) => selected.includes(id);
	function toggle(id: number) {
		selected = isSelected(id) ? selected.filter((x) => x !== id) : [...selected, id];
	}
	function idsIn(n: GroupNode): number[] {
		return [...new Set([...n.stations.map((s) => s.id), ...n.children.flatMap(idsIn)])];
	}
	function toggleNode(n: GroupNode) {
		const ids = idsIn(n);
		const all = ids.length > 0 && ids.every(isSelected);
		selected = all ? selected.filter((x) => !ids.includes(x)) : [...new Set([...selected, ...ids])];
	}

	const where = (n: GroupNode) => (n.dim === 'group' ? n.value ?? '' : '');

	function newGroup(parent: string) {
		const name = window.prompt(parent ? `Name of the new group inside "${parent}"` : 'Name of the new group (use / for groups inside groups)')?.trim();
		if (!name) return;
		const path = normalizeFolder(parent ? `${parent}/${name}` : name);
		if (!path) return;
		if (!extra.includes(path)) extra = [...extra, path];
		for (let p = path; p; p = folderParent(p)) open[`g:${p}`] = true;
	}
	function rename(path: string) {
		const name = window.prompt('New name for the group', folderName(path))?.trim();
		if (!name || name.includes('/')) return;
		const to = normalizeFolder(folderParent(path) ? `${folderParent(path)}/${name}` : name);
		if (to && to !== path) onrenamegroup(path, to);
	}
	function removeGroup(n: GroupNode) {
		const path = n.value ?? '';
		if (n.total === 0) {
			extra = extra.filter((p) => !isInside(p, path));
			if (!stations.some((s) => s.groups.some((g) => isInside(g, path)))) return;
		}
		const parent = folderParent(path);
		const what = n.total === 0 ? '' : ` Its ${n.total} ${n.total === 1 ? 'station' : 'stations'} stay in the library; they leave the group (and groups inside it move up into ${parent ? `"${parent}"` : 'the top'}).`;
		if (window.confirm(`Delete the group "${path}"?${what}`)) ondeletegroup(path);
	}

	// ---- drag and drop ----
	type From = { dim: GroupDim; value: string }[];
	type Payload = { kind: 'stations'; ids: number[]; from: From } | { kind: 'group'; path: string };
	function startDrag(e: DragEvent, payload: Payload) {
		e.dataTransfer?.setData('text/plain', JSON.stringify(payload));
		if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove';
	}
	function chainOf(nodes: GroupNode[]): From {
		return nodes.filter((n) => n.dim).map((n) => ({ dim: n.dim!, value: n.value ?? '' }));
	}
	function dragOver(e: DragEvent, k: string) {
		if (!admin) return;
		e.preventDefault();
		e.stopPropagation();
		over = k;
	}
	/** Dropping stations on a group (or country, tag...) gives them that value; dragging from inside another of the same kind moves them, and Alt copies. */
	function dropOn(e: DragEvent, target: GroupNode | null) {
		e.preventDefault();
		e.stopPropagation();
		over = null;
		let p: Payload;
		try {
			p = JSON.parse(e.dataTransfer?.getData('text/plain') ?? '') as Payload;
		} catch {
			return;
		}
		const alt = e.altKey;
		if (p.kind === 'group') {
			const path = p.path;
			const into = target?.dim === 'group' ? (target.value ?? '') : target === null && dims[0] === 'group' ? '' : null;
			if (into === null) return;
			if (into === path || isInside(into, path) || folderParent(path) === into) return;
			onrenamegroup(path, normalizeFolder(into ? `${into}/${folderName(path)}` : folderName(path)));
			if (into) open[`g:${into}`] = true;
			return;
		}
		const dim = target?.dim ?? (dims[0] === 'group' ? 'group' : null);
		if (!dim) return;
		const value = target?.value ?? '';
		const source = p.from.find((f) => f.dim === dim && f.value !== '' && f.value !== value);
		if (value === '') {
			// the "none" bucket: take the value it was dragged from away
			const away = p.from.find((f) => f.dim === dim && f.value !== '');
			if (away && !alt) onbulk(p.ids, FIELD[dim], { remove: [away.value] });
		} else {
			onbulk(p.ids, FIELD[dim], { add: [value], ...(source && !alt ? { remove: [source.value] } : {}) });
			if (dim === 'group') open[`g:${value}`] = true;
		}
		if (selected.length) selected = [];
	}
	function rowDrag(e: DragEvent, s: Station, chain: GroupNode[]) {
		startDrag(e, { kind: 'stations', ids: isSelected(s.id) ? selected : [s.id], from: chainOf(chain) });
	}

	/** Other values of what the list is grouped by, for "also in…". */
	function also(s: Station, chain: GroupNode[]): string[] {
		const last = [...chain].reverse().find((n) => n.dim);
		if (!last?.dim) return [];
		return valuesOf(s, last.dim).filter((v) => v !== last.value).map((v) => valueLabel(last.dim!, v));
	}
	const openKey = (n: GroupNode) => (n.dim === 'group' ? `g:${n.value}` : n.key);
</script>

{#snippet row(s: Station, chain: GroupNode[])}
	<li
		class={`flex flex-wrap items-center gap-3 p-3 ${editingId === s.id ? 'bg-muted/60' : ''}`}
		draggable={admin}
		ondragstart={(e) => rowDrag(e, s, chain)}
	>
		{#if admin}
			<input type="checkbox" class="size-4" checked={isSelected(s.id)} onchange={() => toggle(s.id)} aria-label={`Select ${s.name}`} />
		{/if}
		<img src={s.logoId ? `/logo/${s.logoId}.png` : '/media/default.png'} alt="" class="size-10 rounded" loading="lazy" draggable="false" />
		<div class="min-w-0 flex-1">
			<div class="font-medium">{s.name}</div>
			<div class="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
				{#if s.countries.length}<span>{s.countries.join(', ')}</span>{/if}
				{#if s.languages.length}<span>{s.languages.join(', ')}</span>{/if}
				{#if s.tags.length}<span>{s.tags.join(', ')}</span>{/if}
				{#if also(s, chain).length}<span class="text-foreground/70 italic">also in {also(s, chain).join(', ')}</span>{/if}
			</div>
		</div>
		{#if admin}
			<Button variant="outline" size="sm" onclick={() => onedit(s)}>Edit</Button>
			<Button variant="ghost" size="sm" onclick={() => ondelete(s)}>Delete</Button>
		{/if}
	</li>
{/snippet}

{#snippet node(n: GroupNode, chain: GroupNode[])}
	{@const all = [...chain, n]}
	<details
		class={`rounded-md border ${over === n.key ? 'border-primary bg-muted/50' : ''}`}
		open={filtering ? true : open[openKey(n)]}
		ontoggle={(e) => {
			if (!filtering) open[openKey(n)] = (e.currentTarget as HTMLDetailsElement).open;
		}}
		ondragover={(e) => dragOver(e, n.key)}
		ondragleave={() => {
			if (over === n.key) over = null;
		}}
		ondrop={(e) => admin && dropOn(e, n)}
	>
		<summary class="flex flex-wrap items-center gap-2 p-3 select-none" draggable={admin && n.dim === 'group'} ondragstart={(e) => n.dim === 'group' && startDrag(e, { kind: 'group', path: n.value ?? '' })}>
			{#if admin && n.total > 0}
				<input
					type="checkbox"
					class="size-4"
					checked={idsIn(n).every(isSelected)}
					onclick={(e) => e.stopPropagation()}
					onchange={() => toggleNode(n)}
					aria-label={`Select the stations in ${n.label}`}
				/>
			{/if}
			<span class={`cursor-pointer font-medium ${n.value === '' ? 'text-muted-foreground' : ''}`}>{n.label}</span>
			<span class="text-muted-foreground text-xs">{n.total} {n.total === 1 ? 'station' : 'stations'}</span>
			{#if admin && n.dim === 'group' && n.value}
				<span class="ml-auto flex gap-1" role="toolbar" aria-label={`Actions for ${n.label}`}>
					<Button type="button" size="icon-xs" variant="ghost" title="New group inside" aria-label={`New group inside ${n.label}`} onclick={(e: MouseEvent) => { e.preventDefault(); newGroup(n.value ?? ''); }}><FolderPlusIcon /></Button>
					<Button type="button" size="icon-xs" variant="ghost" title="Rename" aria-label={`Rename ${n.label}`} onclick={(e: MouseEvent) => { e.preventDefault(); rename(n.value ?? ''); }}><PencilIcon /></Button>
					<Button type="button" size="icon-xs" variant="ghost" title="Delete the group (its stations stay in the library)" aria-label={`Delete ${n.label}`} onclick={(e: MouseEvent) => { e.preventDefault(); removeGroup(n); }}><Trash2Icon /></Button>
				</span>
			{/if}
		</summary>
		<div class="border-t p-2">
			{#if n.children.length === 0 && n.stations.length === 0}
				<p class="text-muted-foreground px-1 pb-1 text-sm">Empty. Drag stations here.</p>
			{/if}
			{#if n.children.length > 0}
				<div class="mb-2 flex flex-col gap-2">
					{#each n.children as c (c.key)}
						{@render node(c, all)}
					{/each}
				</div>
			{/if}
			{#if n.stations.length > 0}
				<ul class="divide-y rounded-md border">
					{#each sorted(n.stations) as s (s.id)}
						{@render row(s, all)}
					{/each}
				</ul>
			{/if}
		</div>
	</details>
{/snippet}

{#if admin && dims[0] === 'group'}
	<div class="mb-3">
		<Button type="button" size="sm" variant="outline" onclick={() => newGroup('')}>New group</Button>
		<span class="text-muted-foreground ml-2 text-xs">Drag stations onto a group to add them (from inside another group they move; hold Alt to copy). Drag a group onto another to nest it.</span>
	</div>
{/if}

<div class="flex flex-col gap-2">
	{#if dims[0] === 'group'}
		<div
			class={`rounded-md border border-dashed p-3 text-sm ${over === '' ? 'border-primary bg-muted/50' : 'text-muted-foreground'}`}
			role="group"
			aria-label="Top level"
			ondragover={(e) => dragOver(e, '')}
			ondragleave={() => {
				if (over === '') over = null;
			}}
			ondrop={(e) => admin && dropOn(e, null)}
		>
			Not in a group ({tree.stations.length}). Drop a group here to take it out of its parent.
		</div>
	{/if}
	{#if tree.stations.length > 0}
		<ul class="divide-y rounded-md border">
			{#each sorted(tree.stations) as s (s.id)}
				{@render row(s, [tree])}
			{/each}
		</ul>
	{/if}
	{#each tree.children as c (c.key)}
		{@render node(c, [tree])}
	{/each}
	{#if tree.children.length === 0 && tree.stations.length === 0}
		<p class="text-muted-foreground text-sm">No stations to show.</p>
	{/if}
</div>
