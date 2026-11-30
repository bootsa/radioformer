import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFolderTree, folderName, folderParent, inFolder, isInside, movedFolderPath, normalizeFolder, topFolder } from './folders.ts';
import { Station } from './station.ts';

const st = (id: number, name: string, collection = '') => Station.parse({ id, name, streamUrl: 'http://x/y', collection });
const stations = [st(1, 'zeta'), st(2, 'BBC Radio 2', 'UK/BBC'), st(3, 'bbc radio 10', 'UK/BBC'), st(4, 'FIP', 'France'), st(5, 'alpha'), st(6, 'Heart', 'UK'), st(7, 'T', 'TESTS')];

test('paths are tidied, and their parts can be taken apart', () => {
  assert.equal(normalizeFolder(' UK / BBC / '), 'UK/BBC');
  assert.equal(normalizeFolder('//a//b/'), 'a/b');
  assert.equal(normalizeFolder('   '), '');
  assert.equal(folderParent('UK/BBC'), 'UK');
  assert.equal(folderParent('UK'), '');
  assert.equal(folderName('UK/BBC'), 'BBC');
  assert.equal(topFolder('UK/BBC/Local'), 'UK');
  assert.equal(isInside('UK/BBC', 'UK'), true);
  assert.equal(isInside('UKX/BBC', 'UK'), false); // a prefix of the text is not a parent folder
  assert.equal(isInside('UK', 'UK'), true);
  assert.equal(isInside('anything', ''), true);
});

test('moving a folder changes the path of what is inside it', () => {
  assert.equal(movedFolderPath('UK/BBC', 'UK', 'Britain'), 'Britain/BBC');
  assert.equal(movedFolderPath('UK', 'UK', 'World/UK'), 'World/UK');
  assert.equal(movedFolderPath('France', 'UK', 'Britain'), 'France');
  assert.equal(movedFolderPath('UKX', 'UK', 'Britain'), 'UKX');
});

test('the tree: unfiled stations at the top, folders by name, sub-folders inside, counts include everything below', () => {
  const t = buildFolderTree(stations);
  assert.deepEqual(t.stations.map((s) => s.name), ['alpha', 'zeta']);
  assert.deepEqual(t.folders.map((f) => f.name), ['France', 'TESTS', 'UK']);
  const uk = t.folders.find((f) => f.name === 'UK')!;
  assert.deepEqual(uk.stations.map((s) => s.name), ['Heart']);
  assert.deepEqual(uk.folders.map((f) => f.path), ['UK/BBC']);
  assert.deepEqual(uk.folders[0]!.stations.map((s) => s.name), ['BBC Radio 2', 'bbc radio 10']); // numbers sort as numbers
  assert.equal(uk.total, 3);
  assert.equal(t.total, 7);
});

test('a hidden folder, and everything in it, is left out; extra empty folders are shown', () => {
  const t = buildFolderTree(stations, ['New/Sub', 'TESTS/Hidden'], (p) => p === 'TESTS' || p.startsWith('TESTS/'));
  assert.deepEqual(t.folders.map((f) => f.name), ['France', 'New', 'UK']);
  assert.equal(t.folders.find((f) => f.name === 'New')!.folders[0]!.path, 'New/Sub');
  assert.equal(t.total, 6);
});

test('moving a station gives its data with the new folder and no id', () => {
  const moved = inFolder(stations[1]!, '  TESTS / x ');
  assert.equal(moved.collection, 'TESTS/x');
  assert.equal('id' in moved, false);
  assert.equal(inFolder(stations[1]!, '').collection, '');
});
