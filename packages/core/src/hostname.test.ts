import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hostnameFor } from './hostname.ts';

test('a radio name becomes a host name', () => {
  assert.equal(hostnameFor('Prancehall'), 'prancehall');
  assert.equal(hostnameFor('Dancehall+'), 'dancehall-plus');
  assert.equal(hostnameFor('  Kitchen  Radio!! '), 'kitchen-radio');
  assert.equal(hostnameFor('Küche Rádio'), 'kuche-radio');
  assert.equal(hostnameFor('日本'), ''); // nothing usable: the caller falls back to a default
  assert.equal(hostnameFor('a'.repeat(80)).length, 63);
  assert.equal(hostnameFor('x'.repeat(62) + '-y'), 'x'.repeat(62)); // no hyphen left at the end after cutting
});
