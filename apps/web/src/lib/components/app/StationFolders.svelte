<script lang="ts">
	import { groupByFolder, type Station } from '@radioformer/core';
	import { Button } from '#lib/components/ui/button/index.js';

	interface Props {
		stations: Station[];
		/** Signed in: stations can be changed, moved and deleted. */
		admin: boolean;
		onedit: (s: Station) => void;
		ondelete: (s: Station) => void;
		/** Called with the station and the folder to move it to (empty for no folder). */
		onmove: (s: Station, folder: string) => void;
	}
	let { stations, admin, onedit, ondelete, onmove }: Props = $props();

	/** Folders made here that no station is in yet: they are saved once a station is moved into them. */
	let extra = $state<string[]>([]);
	let open = $state<Record<string, boolean>>({});
	/** The folder a dragged station is over. */
	let over = $state<string | null>(null);

	const groups = $derived(groupByFolder(stations, extra));
	const key = (name: string) => (name === '' ? '__none__' : name);
	const label = (name: string) => (name === '' ? 'No folder' : name);

	function newFolder(): string | null {
		const name = window.prompt('Name of the new folder')?.trim();
		if (!name) return null;
		if (!extra.includes(name)) extra = [...extra, name];
		open[key(name)] = true;
		return name;
	}

	function move(s: Station, folder: string) {
		if (s.collection === folder) return;
		open[key(folder)] = true;
		onmove(s, folder);
	}

	function drop(e: DragEvent, folder: string) {
		e.preventDefault();
		over = null;
		const id = Number(e.dataTransfer?.getData('text/plain'));
		const s = stations.find((x) => x.id === id);
		if (s) move(s, folder);
	}

	const NEW = '__new__';
	const NONE = '__none__';
	function chosen(e: Event & { currentTarget: HTMLSelectElement }, s: Station) {
		const v = e.currentTarget.value;
		e.currentTarget.value = '';
		if (v === '') return;
		if (v === NEW) {
			const name = newFolder();
			if (name) move(s, name);
		} else move(s, v === NONE ? '' : v);
	}
</script>

{#if admin}
	<div class="mb-2 flex items-center gap-2">
		<Button type="button" size="sm" variant="outline" onclick={() => newFolder()}>New folder</Button>
		<span class="text-muted-foreground text-xs">Drag a station onto a folder, or use its "Move to" list.</span>
	</div>
{/if}

<div class="flex flex-col gap-2">
	{#each groups as g (g.name)}
		<details
			class={`rounded-md border ${over === g.name ? 'border-primary bg-muted/50' : ''}`}
			bind:open={open[key(g.name)]}
			ondragover={(e) => {
				if (!admin) return;
				e.preventDefault();
				over = g.name;
			}}
			ondragleave={() => {
				if (over === g.name) over = null;
			}}
			ondrop={(e) => admin && drop(e, g.name)}
		>
			<summary class="flex cursor-pointer items-center gap-2 p-3 font-medium select-none">
				<span>{label(g.name)}</span>
				<span class="text-muted-foreground text-xs font-normal">{g.stations.length} {g.stations.length === 1 ? 'station' : 'stations'}</span>
			</summary>
			{#if g.stations.length === 0}
				<p class="text-muted-foreground px-3 pb-3 text-sm">{g.name === '' ? 'Every station is in a folder.' : 'Empty. Drag a station here.'}</p>
			{:else}
				<ul class="divide-y border-t">
					{#each g.stations as s (s.id)}
						<li
							class="flex flex-wrap items-center gap-3 p-3"
							draggable={admin}
							ondragstart={(e) => {
								e.dataTransfer?.setData('text/plain', String(s.id));
								if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
							}}
						>
							<img src={s.logoId ? `/logo/${s.logoId}.png` : '/media/default.png'} alt="" class="size-10 rounded" loading="lazy" draggable="false" />
							<div class="min-w-0 flex-1">
								<div class="font-medium">{s.name}</div>
								<div class="text-muted-foreground text-xs">
									{[s.directoryId ? 'has an original-directory id' : '', s.metadataSource].filter(Boolean).join(' · ') || ' '}
								</div>
							</div>
							{#if admin}
								<select
									class="border-input bg-background h-8 rounded-md border px-1 text-sm"
									aria-label={`Move ${s.name} to another folder`}
									onchange={(e) => chosen(e, s)}
								>
									<option value="">Move to…</option>
									{#each groups.filter((x) => x.name !== s.collection && x.name !== '') as f (f.name)}
										<option value={f.name}>{f.name}</option>
									{/each}
									{#if s.collection !== ''}<option value={NONE}>No folder</option>{/if}
									<option value={NEW}>New folder…</option>
								</select>
								<Button variant="outline" size="sm" onclick={() => onedit(s)}>Edit</Button>
								<Button variant="ghost" size="sm" onclick={() => ondelete(s)}>Delete</Button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</details>
	{/each}
</div>
