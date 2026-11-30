<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import { Station, isInside, movedFolderPath, normalizeFolder } from '@radioformer/core';
	import StationTree from './StationTree.svelte';

	let { Hst }: { Hst: HstApi } = $props();
	const st = (id: number, name: string, collection = '', extra = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', collection, ...extra });
	let stations = $state([
		st(1, 'FIP', 'France', { metadataSource: 'radiofrance:7', directoryId: '8559024957008661' }),
		st(2, 'Rádio Comercial', 'Portugal'),
		st(3, 'M80', 'Portugal'),
		st(4, 'BBC Radio 6 Music', 'UK/BBC', { metadataSource: 'bbc:bbc_6music' }),
		st(5, 'BBC Radio 4', 'UK/BBC'),
		st(6, 'Heart', 'UK'),
		st(7, 'Test: line breaks', 'TESTS'),
		st(8, 'Unfiled station')
	]);
	const log = (what: string) => (...args: unknown[]) => console.log(what, ...args);
	function moveStations(ids: number[], folder: string) {
		stations = stations.map((x) => (ids.includes(x.id) ? { ...x, collection: normalizeFolder(folder) } : x));
	}
	function deleteFolder(path: string) {
		const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
		stations = stations.map((x) => (isInside(x.collection, path) ? { ...x, collection: normalizeFolder(parent + x.collection.slice(path.length)) } : x));
	}
	function moveFolder(from: string, to: string) {
		stations = stations.map((x) => (isInside(x.collection, from) ? { ...x, collection: movedFolderPath(x.collection, from, to) } : x));
	}
</script>

<Hst.Story title="Station tree" group="app">
	<Hst.Variant title="Signed in: folders in folders, drag and drop, multi-select">
		<StationTree {stations} admin={true} devFolders={['TESTS']} showDev={false} onedit={log('edit')} ondelete={log('delete')} onmovestations={moveStations} onmovefolder={moveFolder} ondeletefolder={deleteFolder} />
	</Hst.Variant>
	<Hst.Variant title="Developer mode: the TESTS folder is shown">
		<StationTree {stations} admin={true} devFolders={['TESTS']} showDev={true} onedit={log('edit')} ondelete={log('delete')} onmovestations={moveStations} onmovefolder={moveFolder} ondeletefolder={deleteFolder} />
	</Hst.Variant>
	<Hst.Variant title="Not signed in: read only">
		<StationTree {stations} admin={false} devFolders={['TESTS']} showDev={false} onedit={log('edit')} ondelete={log('delete')} onmovestations={moveStations} onmovefolder={moveFolder} ondeletefolder={deleteFolder} />
	</Hst.Variant>
</Hst.Story>
