import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LONG_PAGE_SECONDS, MAX_TEST_TITLE_BYTES, PAGE_SECONDS, allPages, testFeed } from './testfeed.ts';

test('the line-break pages cycle on their own, each with a different separator', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) seen.add(testFeed('lines', i * PAGE_SECONDS).title);
  assert.ok(seen.size >= 20);
  assert.match(testFeed('lines', 0).title, /^1\/\d+ LF \(0x0A\): LINE-ONE\nLINE-TWO$/);
  assert.match(testFeed('lines', PAGE_SECONDS).title, /CR \(0x0D\): LINE-ONE\rLINE-TWO$/);
});

test('the character pages cycle and carry real letters', () => {
  assert.match(testFeed('charset', 0).title, /ABCDEFGHIJKLMNOPQRSTUVWXYZ/);
  assert.match(testFeed('charset', PAGE_SECONDS * 3).title, /ÀÁÂÃ/);
  assert.equal(testFeed('charset', 0).title, testFeed('charset', PAGE_SECONDS - 1).title); // one page for the whole interval
});

test('the grouped character test shows five pages at a time, one per line', () => {
  const first = testFeed('charset5', 0).title.split('\n');
  assert.equal(first[0], 'Group 1/3');
  assert.equal(first.length, 6);
  assert.match(first[1]!, /^1\/14 ASCII upper/);
  assert.match(first[5]!, /^5\/14 /);
  const last = testFeed('charset5', LONG_PAGE_SECONDS * 2).title.split('\n');
  assert.equal(last.length, 5); // 14 pages: 5 + 5 + 4
  assert.match(last[4]!, /^14\/14 /);
  assert.equal(testFeed('charset5', LONG_PAGE_SECONDS * 3).title, testFeed('charset5', 0).title);
  assert.equal(testFeed('charset5', 0).title, testFeed('charset5', LONG_PAGE_SECONDS - 1).title);
});

test('the one-page character test never changes, has every page and rulers up to the limit', () => {
  const t = testFeed('charsetall', 0).title;
  assert.equal(t, testFeed('charsetall', 99999).title);
  assert.match(t, /\n1\/14 ASCII upper/);
  assert.match(t, /\n14\/14 Apostrophes/);
  assert.ok(Buffer.byteLength(t) <= MAX_TEST_TITLE_BYTES && Buffer.byteLength(t) > MAX_TEST_TITLE_BYTES - 60);
  assert.equal(t, allPages());
  const rulers = [...t.matchAll(/\n@(\d{4}) /g)].map((m) => Number(m[1]));
  assert.ok(rulers.length > 50);
  // each ruler number is the position of its own line
  const first = t.indexOf('\n@' + String(rulers[0]).padStart(4, '0'));
  assert.equal([...t.slice(0, first + 1)].length, rulers[0]! - 0);
});
