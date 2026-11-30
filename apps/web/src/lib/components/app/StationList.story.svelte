<script lang="ts">
	import type { Hst as HstApi } from '@histoire/plugin-svelte';
	import { Station, type ListField } from '@radioformer/core';
	import StationList from './StationList.svelte';

	let { Hst }: { Hst: HstApi } = $props();
	const st = (id: number, name: string, extra = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', ...extra });
	let stations = $state([
		st(1, 'BBC Radio 2', { countries: ['GB'], languages: ['en'], groups: ['BBC'], tags: ['pop'] }),
		st(2, 'BBC Radio 6 Music', { countries: ['GB'], languages: ['en'], groups: ['BBC'], tags: ['alt'] }),
		st(3, 'Heart', { countries: ['GB'], languages: ['en'], tags: ['pop'] }),
		st(4, 'Euronews', { countries: ['GB', 'FR'], languages: ['en', 'fr'], groups: ['News', 'BBC'], tags: ['news'] }),
		st(5, 'Rádio Comercial', { countries: ['PT'], languages: ['pt'], tags: ['pop'] }),
		st(6, 'M80', { countries: ['PT'], languages: ['pt'], tags: ['oldies'] }),
		st(7, 'Test: line breaks', { groups: ['TESTS'] })
	]);
	let selected = $state<number[]>([]);
	const log = (what: string) => (...args: unknown[]) => console.log(what, ...args);
	function bulk(ids: number[], field: ListField, edit: { add?: string[]; remove?: string[] }) {
		stations = stations.map((s) => (ids.includes(s.id) ? { ...s, [field]: [...new Set([...s[field].filter((v) => !(edit.remove ?? []).includes(v)), ...(edit.add ?? [])])] } : s));
	}
</script>

<Hst.Story title="Station list" group="app">
	<Hst.Variant title="Country, then group">
		<StationList {stations} dims={['country', 'group']} admin={true} devFolders={['TESTS']} bind:selected onedit={log('edit')} ondelete={log('delete')} onbulk={bulk} onrenamegroup={log('rename')} ondeletegroup={log('delete group')} />
	</Hst.Variant>
	<Hst.Variant title="Group (the radio's folders)">
		<StationList {stations} dims={['group']} admin={true} devFolders={['TESTS']} bind:selected onedit={log('edit')} ondelete={log('delete')} onbulk={bulk} onrenamegroup={log('rename')} ondeletegroup={log('delete group')} />
	</Hst.Variant>
	<Hst.Variant title="Flat list, sorted by country, developer mode on">
		<StationList {stations} dims={[]} sortBy="country" admin={true} devFolders={['TESTS']} showDev={true} bind:selected onedit={log('edit')} ondelete={log('delete')} onbulk={bulk} onrenamegroup={log('rename')} ondeletegroup={log('delete group')} />
	</Hst.Variant>
	<Hst.Variant title="Not signed in: read only">
		<StationList {stations} dims={['tag']} admin={false} devFolders={['TESTS']} bind:selected onedit={log('edit')} ondelete={log('delete')} onbulk={bulk} onrenamegroup={log('rename')} ondeletegroup={log('delete group')} />
	</Hst.Variant>
</Hst.Story>
