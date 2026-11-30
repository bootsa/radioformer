import assert from 'node:assert/strict';
import { test } from 'node:test';
import { groupByFolder, inFolder } from './folders.ts';
import { Station } from './station.ts';

const st = (id: number, name: string, collection = '') => Station.parse({ id, name, streamUrl: 'http://x/y', collection });
const stations = [st(1, 'zeta'), st(2, 'BBC Radio 2', 'UK'), st(3, 'bbc radio 10', 'UK'), st(4, 'FIP', 'France'), st(5, 'alpha'), st(6, 'M80', 'Portugal')];

test('unfiled stations first, then folders by name, stations by name inside', () => {
  const g = groupByFolder(stations);
  assert.deepEqual(g.map((x) => x.name), ['', 'France', 'Portugal', 'UK']);
  assert.deepEqual(g[0]!.stations.map((s) => s.name), ['alpha', 'zeta']);
  assert.deepEqual(g[3]!.stations.map((s) => s.name), ['BBC Radio 2', 'bbc radio 10']); // numbers sort as numbers
});

test('an empty folder can be listed, and there is always the "no folder" group', () => {
  const g = groupByFolder([], ['TESTS', ' ', 'TESTS']);
  assert.deepEqual(g.map((x) => [x.name, x.stations.length]), [['', 0], ['TESTS', 0]]);
});

test('moving a station gives its data with the new folder and no id', () => {
  const moved = inFolder(stations[1]!, '  TESTS ');
  assert.equal(moved.collection, 'TESTS');
  assert.equal('id' in moved, false);
  assert.equal(moved.name, 'BBC Radio 2');
  assert.equal(inFolder(stations[1]!, '').collection, '');
});
