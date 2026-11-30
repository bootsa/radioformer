<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import { Station } from '@radioformer/core';
	import StationFolders from './StationFolders.svelte';

	let { Hst }: { Hst: HstApi } = $props();
	const st = (id: number, name: string, collection = '', extra = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', collection, ...extra });
	let stations = $state([
		st(1, 'FIP', 'France', { metadataSource: 'radiofrance:7', directoryId: '8559024957008661' }),
		st(2, 'Rádio Comercial', 'Portugal'),
		st(3, 'M80', 'Portugal'),
		st(4, 'BBC Radio 6 Music', 'UK', { metadataSource: 'bbc:bbc_6music' }),
		st(5, 'Test: line breaks', 'TESTS'),
		st(6, 'Unfiled station')
	]);
	const log = (what: string) => (...args: unknown[]) => console.log(what, ...args);
	function move(s: Station, folder: string) {
		stations = stations.map((x) => (x.id === s.id ? { ...x, collection: folder } : x));
	}
</script>

<Hst.Story title="Station folders" group="app">
	<Hst.Variant title="Signed in: move and edit">
		<StationFolders {stations} admin={true} onedit={log('edit')} ondelete={log('delete')} onmove={move} />
	</Hst.Variant>
	<Hst.Variant title="Not signed in: read only">
		<StationFolders {stations} admin={false} onedit={log('edit')} ondelete={log('delete')} onmove={move} />
	</Hst.Variant>
</Hst.Story>
