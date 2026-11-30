<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import RadioDisplayPreview from './RadioDisplayPreview.svelte';
	import { GENERIC_MODEL, RADIO_MODELS } from '#lib/radioModels.js';

	let { Hst }: { Hst: HstApi } = $props();
	const model = RADIO_MODELS[0] ?? GENERIC_MODEL;
</script>

<Hst.Story title="Radio display preview" group="app">
	<Hst.Variant title="Show and track with a blank line">
		<RadioDisplayPreview title={'Show: Chris Hawkins\n\nTrack: Jim James - In The Moment'} stationName="BBC Radio 6 Music" {model} />
	</Hst.Variant>
	<Hst.Variant title="Long text is cut off after the visible lines">
		<RadioDisplayPreview title={'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'} stationName="Test" {model} />
	</Hst.Variant>
</Hst.Story>
