<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import { NO_FILTER, Station, matchesFilter } from '@radioformer/core';
	import StationFilters from './StationFilters.svelte';

	let { Hst }: { Hst: HstApi } = $props();
	const st = (id: number, name: string, extra = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', ...extra });
	const stations = [
		st(1, 'Rádio Comercial', { country: 'PT', language: 'pt', tags: ['pop'], location: 'Portugal > Lisboa' }),
		st(2, 'M80', { country: 'PT', language: 'pt', tags: ['pop', 'oldies'] }),
		st(3, 'BBC Radio 6 Music', { country: 'GB', language: 'en', tags: ['alt', 'indie'], location: 'United Kingdom > England' }),
		st(4, 'FIP', { country: 'FR', language: 'fr', tags: ['jazz', 'pop'] })
	];
	let filter = $state({ ...NO_FILTER });
	const matching = $derived(stations.filter((s) => matchesFilter(s, filter)).length);
</script>

<Hst.Story title="Station filters" group="app">
	<Hst.Variant title="Filter bar">
		<StationFilters {stations} bind:filter {matching} />
	</Hst.Variant>
</Hst.Story>
