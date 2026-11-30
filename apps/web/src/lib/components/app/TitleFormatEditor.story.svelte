<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import TitleFormatEditor from './TitleFormatEditor.svelte';

	let { Hst }: { Hst: HstApi } = $props();
	let value = $state('Show: {programme}[\n\nTrack: {track}]');
	let empty = $state('');
	const radios = [
		{ id: 1, label: 'DanceHall (Roberts Stream 94i)' },
		{ id: 2, label: 'Kitchen (Roberts Stream 94i)' },
		{ id: 3, label: 'Garage (Other Radio 7)' }
	];
</script>

<Hst.Story title="Title format editor" group="app">
	<Hst.Variant title="With radios of two models">
		<TitleFormatEditor bind:value stationName="BBC Radio 6 Music" {radios} />
	</Hst.Variant>
	<Hst.Variant title="No radio registered yet">
		<TitleFormatEditor bind:value={empty} stationName="FIP" radios={[]} />
	</Hst.Variant>
</Hst.Story>
