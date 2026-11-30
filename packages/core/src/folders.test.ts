import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderName, folderParent, isInside, movedFolderPath, normalizeFolder, topFolder } from './folders.ts';

test('paths are tidied, and their parts can be taken apart', () => {
  assert.equal(normalizeFolder(' UK / BBC / '), 'UK/BBC');
  assert.equal(normalizeFolder('//a//b/'), 'a/b');
  assert.equal(normalizeFolder('   '), '');
  assert.equal(folderParent('UK/BBC'), 'UK');
  assert.equal(folderParent('UK'), '');
  assert.equal(folderName('UK/BBC'), 'BBC');
  assert.equal(topFolder('UK/BBC/Local'), 'UK');
  assert.equal(isInside('UK/BBC', 'UK'), true);
  assert.equal(isInside('UKX/BBC', 'UK'), false); // a prefix of the text is not a parent group
  assert.equal(isInside('UK', 'UK'), true);
  assert.equal(isInside('anything', ''), true);
});

test('moving a group changes the path of what is inside it', () => {
  assert.equal(movedFolderPath('UK/BBC', 'UK', 'Britain'), 'Britain/BBC');
  assert.equal(movedFolderPath('UK', 'UK', 'World/UK'), 'World/UK');
  assert.equal(movedFolderPath('France', 'UK', 'Britain'), 'France');
  assert.equal(movedFolderPath('UKX', 'UK', 'Britain'), 'UKX');
});
