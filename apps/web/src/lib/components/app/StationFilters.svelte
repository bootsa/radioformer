<script lang="ts">
	import { countryName, facets, isFiltering, languageName, NO_FILTER, type Station, type StationFilter } from '@radioformer/core';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';

	interface Props {
		/** All stations: the lists offer what exists. */
		stations: Station[];
		filter: StationFilter;
		/** How many stations match now. */
		matching: number;
	}
	let { stations, filter = $bindable(), matching }: Props = $props();

	const f = $derived(facets(stations));
	const active = $derived(isFiltering(filter));
	const toggleTag = (tag: string) => (filter = { ...filter, tags: filter.tags.includes(tag) ? filter.tags.filter((t) => t !== tag) : [...filter.tags, tag] });
	const selectClass = 'border-input bg-background h-9 rounded-md border px-2 text-sm';
</script>

<div class="mb-3 flex flex-col gap-2 rounded-md border p-3" role="search" aria-label="Filter the stations">
	<div class="flex flex-wrap items-center gap-2">
		<Input class="max-w-xs min-w-40 flex-1" type="search" placeholder="Search name, tags, place…" aria-label="Search stations" bind:value={filter.text} />
		<select class={selectClass} aria-label="Language" bind:value={filter.language}>
			<option value="">Any language</option>
			{#each f.languages as [code, n] (code)}<option value={code}>{languageName(code)} ({n})</option>{/each}
		</select>
		<select class={selectClass} aria-label="Country" bind:value={filter.country}>
			<option value="">Any country</option>
			{#each f.countries as [code, n] (code)}<option value={code}>{countryName(code)} ({n})</option>{/each}
		</select>
		<select class={selectClass} aria-label="Location" bind:value={filter.location}>
			<option value="">Any location</option>
			{#each f.locations as [place, n] (place)}<option value={place}>{place} ({n})</option>{/each}
		</select>
		{#if active}
			<Button type="button" size="sm" variant="ghost" onclick={() => (filter = { ...NO_FILTER })}>Clear filter</Button>
		{/if}
	</div>
	{#if f.tags.length > 0}
		<div class="flex flex-wrap items-center gap-1" role="group" aria-label="Tags">
			<span class="text-muted-foreground mr-1 text-xs">Tags</span>
			{#each f.tags as [tag, n] (tag)}
				<Button
					type="button"
					size="xs"
					variant={filter.tags.includes(tag) ? 'default' : 'outline'}
					aria-pressed={filter.tags.includes(tag)}
					title={tag.includes('/') ? `${tag}: stations with this tag or one below it` : 'Stations with this tag or one below it'}
					onclick={() => toggleTag(tag)}
				>{tag.replaceAll('/', ' › ')} ({n})</Button>
			{/each}
		</div>
	{/if}
	{#if active}
		<p class="text-muted-foreground text-xs" aria-live="polite">{matching} of {stations.length} {stations.length === 1 ? 'station' : 'stations'} match. Moving and editing work on what is shown.</p>
	{/if}
</div>
