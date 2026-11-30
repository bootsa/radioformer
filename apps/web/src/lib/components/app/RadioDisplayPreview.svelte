<script lang="ts">
	import type { RadioModel } from '#lib/radioModels.js';

	interface Props {
		/** The text of the title as the radio would be sent it (line breaks included). */
		title: string;
		stationName: string;
		model: RadioModel;
		/** Address of the station picture. */
		image?: string;
		mode?: string;
	}
	let { title, stationName, model, image = '', mode = 'Internet radio' }: Props = $props();
</script>

<div class="w-full max-w-sm overflow-hidden rounded-md border border-cyan-300/40 bg-[#0a1a8f] font-sans text-cyan-300 select-none" aria-label="Preview of the radio display">
	<div class="flex justify-between border-b border-cyan-300/50 px-2 py-1 text-sm">
		<span>{mode}</span>
		<span>12:00</span>
	</div>
	<div class="truncate px-2 pt-1 text-base">{stationName || 'Station'}</div>
	<div class="flex gap-2 p-2">
		<div class="flex size-24 shrink-0 items-center justify-center overflow-hidden bg-green-400/80 text-xs text-[#0a1a8f]">
			{#if image}<img src={image} alt="" class="size-full object-cover" />{:else}logo{/if}
		</div>
		<div
			class="text-[0.8rem] leading-tight break-words whitespace-pre-wrap"
			style="width: {model.textWidthEm}em; max-height: {model.maxLines * 1.25}em; overflow: hidden;"
			data-testid="preview-text"
		>{title}</div>
	</div>
</div>
