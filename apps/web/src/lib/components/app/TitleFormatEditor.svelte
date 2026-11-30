<script lang="ts">
	import { renderTitle, SCRIPT_SOURCE, scriptPages, toDisplayText, type NowPlaying, type RadioInfo } from '@radioformer/core';
	import { tick } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { registeredModels } from '#lib/radioModels.js';
	import RadioDisplayPreview from './RadioDisplayPreview.svelte';

	interface Props {
		value: string;
		stationName: string;
		/** Address of the station picture. */
		image?: string;
		/** What the station's feed says right now, when it has one. */
		live?: NowPlaying | null;
		radios: Pick<RadioInfo, 'id' | 'label'>[];
		/** The station's metadata source; `script:N` makes the format a hand-written script of pages. */
		source?: string;
	}
	let { value = $bindable(''), stationName, image = '', live = null, radios, source = '' }: Props = $props();

	const track = (title: string, artist: string, album = '', year: number | null = null) => ({ title, artist, album, year, label: '', cover: '', start: 0, end: 1 });
	const SAMPLES: Record<'track' | 'gap', NowPlaying> = {
		track: {
			title: 'Jim James - In The Moment',
			track: track('In The Moment', 'Jim James', 'Eternally Even', 2016),
			programme: { title: 'Chris Hawkins', start: 0, end: 1 },
			previous: [track('Fire and Rain', 'James Taylor')],
			next: track('Only', 'Lydia Kitto'),
			fetchedAt: 0
		},
		gap: { title: 'Chris Hawkins', track: null, programme: { title: 'Chris Hawkins', start: 0, end: 1 }, previous: [track('Fire and Rain', 'James Taylor')], next: null, fetchedAt: 0 }
	};
	let sample = $state<'track' | 'gap' | 'live'>('track');
	const data = $derived(sample === 'live' && live ? live : SAMPLES[sample === 'gap' ? 'gap' : 'track']);
	const scriptSeconds = $derived(Number(SCRIPT_SOURCE.exec(source)?.[1] ?? 0));
	const pages = $derived(scriptSeconds > 0 ? scriptPages(value) : []);
	let pageIndex = $state(0);
	/** A script is shown as written; otherwise the format is filled in with the sample or live data. */
	const shown = $derived(scriptSeconds > 0 ? (pages[Math.min(pageIndex, pages.length - 1)] ?? '') : renderTitle(data, value));
	const models = $derived(registeredModels(radios));

	/** Values to put in the title: they replace the selected text. */
	const VARIABLES: [string, string][] = [
		['Artist', 'artist'],
		['Title', 'title'],
		['Artist - Title', 'track'],
		['Album', 'album'],
		['Year', 'year'],
		['Label', 'label'],
		['Programme', 'programme'],
		['Next', 'next'],
		['Previous', 'previous']
	];

	let area = $state<HTMLTextAreaElement | null>(null);

	/** `replace`: the text takes the place of the selection. `wrap`: the selection is put inside square brackets (an optional part). */
	async function put(kind: 'replace' | 'wrap', text = '') {
		const el = area;
		if (!el) return;
		const start = el.selectionStart;
		const end = el.selectionEnd;
		const selected = value.slice(start, end);
		const insert = kind === 'wrap' ? `[${selected}]` : text;
		const from = kind === 'wrap' ? start + 1 : start + insert.length;
		const to = kind === 'wrap' ? from + selected.length : from;
		value = value.slice(0, start) + insert + value.slice(end);
		await tick();
		el.focus();
		el.setSelectionRange(from, to);
	}
</script>

<div class="flex flex-col gap-3">
	<div>
		<Label for="template">Title format</Label>
		<div class="my-1 flex flex-wrap gap-1" role="group" aria-label="Insert into the format">
			{#if scriptSeconds > 0}
				<Button type="button" size="xs" variant="secondary" title="Starts a new page (a line with ---)" onclick={() => put('replace', '\n---\n')}>--- New page</Button>
				<Button type="button" size="xs" variant="secondary" title="Replaces the selection with a line break" onclick={() => put('replace', '\n')}>↵ New line</Button>
			{:else}
			{#each VARIABLES as [label, name] (name)}
				<Button type="button" size="xs" variant="outline" title={`Replaces the selection with {${name}}`} onclick={() => put('replace', `{${name}}`)}>{label}</Button>
			{/each}
			<Button type="button" size="xs" variant="secondary" title="Puts the selection in [ ]: that part is left out when a value in it is empty" onclick={() => put('wrap')}>[ optional part ]</Button>
			<Button type="button" size="xs" variant="secondary" title="Replaces the selection with a line break" onclick={() => put('replace', '\n')}>↵ New line</Button>
			{/if}
		</div>
		<textarea
			id="template"
			bind:this={area}
			bind:value
			rows={scriptSeconds > 0 ? 10 : 4}
			maxlength={5000}
			spellcheck="false"
			placeholder={'Show: {programme}[\n\nTrack: {track}]'}
			class="border-input bg-background w-full rounded-md border px-2 py-1 font-mono text-sm"
		></textarea>
		{#if scriptSeconds > 0}
			<p class="text-muted-foreground mt-1 text-xs">
				Script: pages are separated by a line with only <code>---</code> and each is shown for {scriptSeconds} seconds. The text is sent exactly as written. Special characters: <code>\n \t \f \v \xHH \uHHHH \u{'{'}1F600{'}'}</code>.
			</p>
		{:else}
			<p class="text-muted-foreground mt-1 text-xs">
				Line breaks are kept. Parts in square brackets are left out when a value inside them is empty. Empty means "Artist - Title".
			</p>
		{/if}
	</div>

	<div>
		<div class="mb-2 flex flex-wrap items-center gap-2">
			<span class="text-sm font-medium">Preview</span>
			{#if scriptSeconds > 0}
				{#each pages as _page, i (i)}
					<Button type="button" size="xs" variant={pageIndex === i ? 'default' : 'outline'} onclick={() => (pageIndex = i)}>Page {i + 1}</Button>
				{/each}
			{:else}
			<Button type="button" size="xs" variant={sample === 'track' ? 'default' : 'outline'} onclick={() => (sample = 'track')}>Track playing</Button>
			<Button type="button" size="xs" variant={sample === 'gap' ? 'default' : 'outline'} onclick={() => (sample = 'gap')}>Between tracks</Button>
			{/if}
			{#if live && scriptSeconds === 0}<Button type="button" size="xs" variant={sample === 'live' ? 'default' : 'outline'} onclick={() => (sample = 'live')}>Live from the feed</Button>{/if}
		</div>
		{#if models.length === 0}
			<p class="text-muted-foreground text-sm">No radio has connected yet, so there is nothing to preview. It shows once a radio is registered.</p>
		{:else}
			<div class="flex flex-wrap gap-4">
				{#each models as m (m.key)}
					<figure class="flex flex-col gap-1">
						<RadioDisplayPreview title={scriptSeconds > 0 ? shown : toDisplayText(shown, m.model.profile)} {stationName} model={m.model} {image} />
						<figcaption class="text-muted-foreground text-xs">{m.name}{m.radios.length ? ` (${m.radios.join(', ')})` : ''}. Wrapping is approximate.</figcaption>
					</figure>
				{/each}
			</div>
		{/if}
	</div>
</div>
