import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGroupTree, findNode, valuesOf, type GroupNode } from './groups.ts';
import { Station, editList, normalizeStation } from './station.ts';

const st = (id: number, name: string, extra: Record<string, unknown> = {}) => Station.parse({ id, name, streamUrl: 'http://x/y', ...extra });
const stations = [
  st(1, 'BBC Radio 2', { countries: ['GB'], groups: ['BBC'], tags: ['pop'] }),
  st(2, 'bbc radio 10', { countries: ['GB'], groups: ['BBC/Local'] }),
  st(3, 'Heart', { countries: ['GB'] }),
  st(4, 'M80', { countries: ['PT'], languages: ['pt'] }),
  st(5, 'Euronews', { countries: ['GB', 'FR'], languages: ['en', 'fr'], tags: ['news'], groups: ['News', 'BBC'] }),
  st(6, 'Loose'),
];
const names = (n: GroupNode) => n.stations.map((s) => s.name);
const kids = (n: GroupNode) => n.children.map((c) => c.label);

test('old single-value fields become one-item lists, and lists are tidied', () => {
  const s = st(9, 'x', { country: 'GB', language: 'en', collection: 'UK/BBC', location: '' });
  assert.deepEqual([s.countries, s.languages, s.groups, s.locations], [['GB'], ['en'], ['UK/BBC'], []]);
  const n = normalizeStation(st(9, 'x', { countries: ['pt', 'PT'], groups: [' A / B ', ''], tags: ['Pop', 'pop'] }));
  assert.deepEqual([n.countries, n.groups, n.tags], [['PT'], ['A/B'], ['pop']]);
  assert.deepEqual(editList(['a', 'b'], { add: ['c', 'a'], remove: ['b'] }), ['a', 'c']);
  assert.deepEqual(editList(['a'], { set: ['z'] }), ['z']);
});

test('grouped by group: a hierarchy, ungrouped stations at the top, a station in two groups shows in both', () => {
  const t = buildGroupTree(stations, ['group']);
  assert.deepEqual(names(t), ['Loose', 'M80', 'Heart'].sort((a, b) => a.localeCompare(b)));
  assert.deepEqual(kids(t), ['BBC', 'News']);
  const bbc = t.children[0]!;
  assert.deepEqual(names(bbc), ['BBC Radio 2', 'Euronews']);
  assert.deepEqual(kids(bbc), ['Local']);
  assert.deepEqual(names(bbc.children[0]!), ['bbc radio 10']);
  assert.equal(bbc.total, 3);
  assert.equal(t.total, 6); // Euronews is counted once
});

test('country then group: the BBC stations stay together under their country', () => {
  const t = buildGroupTree(stations, ['country', 'group']);
  assert.deepEqual(kids(t), ['France', 'Portugal', 'United Kingdom', 'No country']);
  const uk = t.children[2]!;
  assert.deepEqual(kids(uk), ['BBC', 'News']);
  assert.deepEqual(names(uk), ['Heart']);
  assert.deepEqual(names(uk.children[0]!), ['BBC Radio 2', 'Euronews']);
  const fr = t.children[0]!;
  assert.deepEqual(kids(fr), ['BBC', 'News']); // Euronews is in two groups, and in two countries
  assert.deepEqual(names(t.children[3]!), ['Loose']);
  assert.equal(findNode(t, [uk.key, uk.children[0]!.key])?.label, 'BBC');
});

test('group then country splits each group by country, after its sub-groups', () => {
  const t = buildGroupTree(stations, ['group', 'country']);
  assert.deepEqual(kids(t), ['BBC', 'News', 'Portugal', 'United Kingdom', 'No country']); // the groups, then the countries of the ungrouped stations
  const bbc = t.children[0]!;
  assert.deepEqual(kids(bbc), ['Local', 'France', 'United Kingdom']); // the sub-group, then the countries of the stations directly in BBC
  assert.deepEqual(names(bbc.children[1]!), ['Euronews']);
  assert.deepEqual(names(bbc.children[2]!), ['BBC Radio 2', 'Euronews']);
  assert.equal(t.stations.length, 0);
  assert.equal(t.total, 6);
});

test('a flat view has just the stations, sorted; tag and language views bucket by value', () => {
  assert.deepEqual(names(buildGroupTree(stations, [])), ['BBC Radio 2', 'bbc radio 10', 'Euronews', 'Heart', 'Loose', 'M80']);
  const tags = buildGroupTree(stations, ['tag']);
  assert.deepEqual(kids(tags), ['news', 'pop']);
  assert.deepEqual(names(tags), ['bbc radio 10', 'Heart', 'Loose', 'M80']); // tags nest like groups, so the untagged stations stay at the top
  assert.deepEqual(valuesOf(stations[4]!, 'language'), ['en', 'fr']);
  assert.deepEqual(kids(buildGroupTree(stations, ['language'])), ['English', 'French', 'Portuguese', 'No language']);
});

test('extra groups with no station yet are listed', () => {
  const t = buildGroupTree([], ['group'], ['New/Sub']);
  assert.deepEqual(kids(t), ['New']);
  assert.equal(t.children[0]!.children[0]!.value, 'New/Sub');
});

test('tags nest like groups: a station with news/international is under news > international', () => {
  const list = [
    st(1, 'A', { tags: ['news'] }),
    st(2, 'B', { tags: ['news/international'] }),
    st(3, 'C', { tags: ['news/international/economic', 'pop'] }),
    st(4, 'D'),
  ];
  const t = buildGroupTree(list, ['tag']);
  assert.deepEqual(kids(t), ['news', 'pop']);
  assert.deepEqual(names(t), ['D']);
  const news = t.children[0]!;
  assert.deepEqual(names(news), ['A']);
  assert.equal(news.total, 3);
  assert.deepEqual(kids(news), ['international']);
  assert.deepEqual(names(news.children[0]!), ['B']);
  assert.equal(news.children[0]!.children[0]!.value, 'news/international/economic');
  const n = normalizeStation(st(5, 'x', { tags: ['News\\International', ' NEWS / international ', 'Pop'] }));
  assert.deepEqual(n.tags, ['news/international', 'pop']);
});
