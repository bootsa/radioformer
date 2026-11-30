<script lang="ts" module>
	import type { Station as FullStation } from '@radioformer/core';
	/** What is sent to save a station: its fields without the id. */
	export type StationBody = Omit<FullStation, 'id'>;
</script>

<script lang="ts">
	import { countryName, languageName, type NowPlaying, type RadioInfo, type Station } from '@radioformer/core';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError, type DirectoryStation } from '#lib/api.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import TitleFormatEditor from './TitleFormatEditor.svelte';

	interface Props {
		/** The station being edited; null for a new one. */
		station: Station | null;
		/** All stations, to see which original-directory ids are taken. */
		stations: Station[];
		radios: Pick<RadioInfo, 'id' | 'label'>[];
		busy?: boolean;
		onsave: (body: StationBody, id: number | null) => void;
		oncancel: () => void;
	}
	let { station, stations, radios, busy = false, onsave, oncancel }: Props = $props();

	const list = (text: string) => [...new Set(text.split(',').map((t) => t.trim()).filter(Boolean))];

	/** The form's own copy: lists are written as comma separated text. */
	function toDraft(s: Station | null) {
		return {
			name: s?.name ?? '',
			streamUrl: s?.streamUrl ?? '',
			logoId: s?.logoId ?? null,
			description: s?.description ?? '',
			transformer: s?.transformer ?? 'none',
			proxyMode: s?.proxyMode ?? 'auto',
			metadataSource: s?.metadataSource ?? '',
			titleTemplate: s?.titleTemplate ?? '',
			directoryId: s?.directoryId ?? '',
			groups: (s?.groups ?? []).join(', '),
			countries: (s?.countries ?? []).join(', '),
			languages: (s?.languages ?? []).join(', '),
			locations: (s?.locations ?? []).join('; '),
			tags: (s?.tags ?? []).join(', ')
		};
	}
	let draft = $state(untrack(() => toDraft(station)));

	let matches = $state<DirectoryStation[] | null>(null);
	let searching = $state(false);
	let live = $state<NowPlaying | null>(null);
	$effect(() => {
		const s = untrack(() => station);
		if (s?.metadataSource) api.nowPlaying(s.id).then((np) => (live = np)).catch(() => {});
	});

	const message = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong');
	const taken = (id: string) => stations.find((s) => s.directoryId === id && s.id !== station?.id);
	const countriesNow = $derived(list(draft.countries));
	const languagesNow = $derived(list(draft.languages));

	function submit(e: SubmitEvent) {
		e.preventDefault();
		onsave(
			{
				name: draft.name,
				streamUrl: draft.streamUrl,
				logoId: draft.logoId,
				description: draft.description,
				transformer: draft.transformer,
				proxyMode: draft.proxyMode as StationBody['proxyMode'],
				metadataSource: draft.metadataSource,
				titleTemplate: draft.titleTemplate,
				directoryId: draft.directoryId,
				groups: list(draft.groups),
				countries: list(draft.countries).map((c) => c.toUpperCase()),
				languages: list(draft.languages).map((l) => l.toLowerCase()),
				locations: draft.locations.split(';').map((t) => t.trim()).filter(Boolean),
				tags: list(draft.tags).map((t) => t.toLowerCase())
			},
			station?.id ?? null
		);
	}

	async function findCounterpart() {
		if (!draft.name.trim()) return toast.error('Give the station a name first');
		searching = true;
		try {
			matches = await api.directorySearch(draft.name);
			if (matches.length === 0) toast.info('Nothing with that name in the original directory');
		} catch (e) {
			toast.error(message(e));
		} finally {
			searching = false;
		}
	}

	/** Take a station of the original directory as this station's counterpart: its id, and its place and genres where ours are empty. */
	function useMatch(m: DirectoryStation) {
		draft.directoryId = m.id;
		if (!draft.locations.trim() && m.location) draft.locations = m.location.slice(0, 100);
		if (!draft.tags.trim() && m.format) draft.tags = m.format.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean).join(', ');
		matches = null;
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>{station ? `Editing "${station.name}"` : 'New station'}</Card.Title>
		<Card.Description>
			{#if station}
				Changes apply to the station itself, so everywhere it appears: {station.groups.length > 1 ? `${station.groups.length} groups, ` : ''}{station.countries.length > 1 ? `${station.countries.length} countries, ` : ''}the radio and the web app.
			{:else}
				Fill in what you know; the lists below take several values.
			{/if}
		</Card.Description>
	</Card.Header>
	<Card.Content>
		<form class="grid gap-3 sm:grid-cols-2" onsubmit={submit}>
			<div><Label for="name">Name</Label><Input id="name" required bind:value={draft.name} /></div>
			<div><Label for="url">Stream address</Label><Input id="url" required type="url" bind:value={draft.streamUrl} /></div>
			<div class="sm:col-span-2"><Label for="description">Description</Label><Input id="description" bind:value={draft.description} /></div>
			<div class="sm:col-span-2">
				<Label for="groups">Groups (a folder on the radio; separate several with commas, nest with /)</Label>
				<Input id="groups" placeholder="BBC, Favourites/Morning" bind:value={draft.groups} />
			</div>
			<div>
				<Label for="countries">Countries (codes, several allowed)</Label>
				<Input id="countries" placeholder="GB, IE" bind:value={draft.countries} />
				{#if countriesNow.length}<p class="text-muted-foreground mt-1 text-xs">{countriesNow.map(countryName).join(', ')}</p>{/if}
			</div>
			<div>
				<Label for="languages">Languages (codes, several allowed)</Label>
				<Input id="languages" placeholder="en, ga" bind:value={draft.languages} />
				{#if languagesNow.length}<p class="text-muted-foreground mt-1 text-xs">{languagesNow.map(languageName).join(', ')}</p>{/if}
			</div>
			<div class="sm:col-span-2">
				<Label for="locations">Locations (separate several with ;)</Label>
				<Input id="locations" placeholder="United Kingdom > England" bind:value={draft.locations} />
			</div>
			<div class="sm:col-span-2">
				<Label for="tags">Tags (comma separated; nest with /, as in news/international/economic)</Label>
				<Input id="tags" placeholder="news/international, talk" bind:value={draft.tags} />
			</div>
			<div>
				<Label for="proxy">How the radio gets the audio</Label>
				<select id="proxy" class="h-9 w-full rounded-md border bg-background px-2 text-sm" bind:value={draft.proxyMode}>
					<option value="auto">Automatic</option>
					<option value="direct">Directly from the stream</option>
					<option value="proxy">Through Radioformer</option>
				</select>
			</div>
			<div>
				<Label for="transformer">Title clean-up</Label>
				<select id="transformer" class="h-9 w-full rounded-md border bg-background px-2 text-sm" bind:value={draft.transformer}>
					<option value="none">None</option>
					<option value="dalet-xml">Dalet XML titles</option>
				</select>
			</div>
			<div class="sm:col-span-2"><Label for="source">Metadata source (radiofrance:7, bbc:bbc_6music, or script:10 for a hand-written test)</Label><Input id="source" bind:value={draft.metadataSource} /></div>
			<div class="sm:col-span-2">
				<TitleFormatEditor bind:value={draft.titleTemplate} stationName={draft.name} image={draft.logoId ? `/logo/${draft.logoId}.png` : ''} {live} {radios} source={draft.metadataSource} />
			</div>
			<div class="rounded-md border p-3 sm:col-span-2">
				<Label for="dirid">Id in the radio's original directory</Label>
				<div class="flex gap-2">
					<Input id="dirid" placeholder="empty: none" bind:value={draft.directoryId} />
					<Button type="button" variant="outline" disabled={searching} onclick={findCounterpart}>{searching ? 'Searching…' : 'Find by name'}</Button>
				</div>
				<p class="text-muted-foreground mt-1 text-xs">With the same id, the radio can fall back to the original station if Radioformer is ever unreachable.</p>
				{#if matches && matches.length > 0}
					<ul class="mt-2 flex max-h-64 flex-col gap-1 overflow-auto">
						{#each matches as m (m.id)}
							<li class="flex items-center gap-2 text-sm">
								{#if m.logo}<img src={m.logo} alt="" class="size-8 rounded" loading="lazy" />{/if}
								<span class="flex-1">{m.name} <span class="text-muted-foreground">{m.format} · {m.location}</span></span>
								{#if taken(m.id)}
									<span class="text-muted-foreground text-xs">used by {taken(m.id)?.name}</span>
								{:else}
									<Button type="button" size="sm" variant="outline" onclick={() => useMatch(m)}>Use</Button>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</div>
			<div class="flex gap-2 sm:col-span-2">
				<Button type="submit" disabled={busy}>Save</Button>
				<Button type="button" variant="ghost" onclick={oncancel}>Cancel</Button>
			</div>
		</form>
	</Card.Content>
</Card.Root>
