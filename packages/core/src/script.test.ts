import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCRIPT_SOURCE, scriptPage, scriptPages, unescapeScript } from './script.ts';

test('escapes become the characters they name; other text is untouched', () => {
  assert.equal(unescapeScript('a\\nb\\tc\\\\d'), 'a\nb\tc\\d');
  assert.equal(unescapeScript('\\u2028|\\u{1F600}|\\x0B|\\f'), ' |😀|\x0b|\f');
  assert.equal(unescapeScript('no escapes, 100% plain & <b>'), 'no escapes, 100% plain & <b>');
  assert.equal(unescapeScript('\\q stays'), '\\q stays');
});

test('pages are split at a line with only ---, and kept exactly', () => {
  assert.deepEqual(scriptPages('one\n  two  \n---\nthree\n\n\n---\n\n---\nfour'), ['one\n  two  ', 'three\n\n', 'four']);
  assert.deepEqual(scriptPages('single page'), ['single page']);
  assert.deepEqual(scriptPages(''), ['']);
  assert.deepEqual(scriptPages('a\r\n---\r\nb'), ['a', 'b']);
});

test('the page changes with time', () => {
  const text = 'A\n---\nB\n---\nC';
  assert.deepEqual([0, 9, 10, 19, 20, 29, 30].map((t) => scriptPage(text, t, 10)), ['A', 'A', 'B', 'B', 'C', 'C', 'A']);
  assert.match('script:10', SCRIPT_SOURCE);
  assert.doesNotMatch('script:', SCRIPT_SOURCE);
  assert.doesNotMatch('bbc:script:1', SCRIPT_SOURCE);
});
