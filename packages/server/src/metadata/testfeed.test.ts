import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PAGE_SECONDS, testFeed } from './testfeed.ts';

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
