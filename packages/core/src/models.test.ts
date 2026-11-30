import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toDisplayText } from './display.ts';
import { BUILTIN_MODELS, ModelFile, modelFor, rulesOf } from './models.ts';

const parse = (v: unknown) => ModelFile.parse(v)[0]!;

test('a model file holds one model or a list, and gets its defaults', () => {
  const m = parse({ id: 'x', name: 'X', match: 'x radio', display: {} });
  assert.deepEqual([m.display.base, m.display.textWidthEm, m.display.maxLines], ['none', 11, 5]);
  assert.equal(ModelFile.parse([{ id: 'a', name: 'A', match: 'a', display: {} }, { id: 'b', name: 'B', match: 'b', display: {} }]).length, 2);
});

test('bad model files are refused', () => {
  assert.throws(() => ModelFile.parse({ id: 'Bad Id', name: 'X', match: 'x', display: {} }));
  assert.throws(() => ModelFile.parse({ id: 'x', name: 'X', match: '(', display: {} }));
  assert.throws(() => ModelFile.parse({ id: 'x', name: 'X', match: 'x', display: { allow: ['zz'] } }));
  assert.throws(() => ModelFile.parse({ id: 'x', name: 'X', match: 'x', display: { replace: { ab: 'c' } } }));
});

test('the built in Stream 94i model cleans titles like the old profile', () => {
  const rules = rulesOf(BUILTIN_MODELS[0]!);
  assert.equal(toDisplayText('“Quote” – 日本', rules), toDisplayText('“Quote” – 日本', 'stream94i'));
});

test('a model can allow, deny and replace characters and set its own limit', () => {
  const m = parse({ id: 'x', name: 'X', match: 'x', display: { base: 'stream94i', allow: ['0416'], deny: ['00E9'], replace: { '~': '-' }, maxChars: 20 } });
  const rules = rulesOf(m);
  assert.equal(toDisplayText('Ж – a~b', rules), 'Ж - a-b'); // the dash is still written plainly
  assert.equal(toDisplayText('é', rules), 'e'); // denied, so it falls back to the plain letter
  assert.ok([...toDisplayText('word '.repeat(10), rules)].length <= 20);
});

test('a model with no changes on the "none" base passes text through', () => {
  const rules = rulesOf(parse({ id: 'x', name: 'X', match: 'x', display: {} }));
  assert.equal(toDisplayText('“x” 日本', rules), '“x” 日本');
});

test('imported models are matched before the built in ones, by radio label', () => {
  const mine = parse({ id: 'mine', name: 'Mine', match: 'stream', display: {} });
  assert.equal(modelFor('DanceHall (Roberts Stream 94i)', [])?.id, 'roberts-stream-94i');
  assert.equal(modelFor('DanceHall (Roberts Stream 94i)', [mine])?.id, 'mine');
  assert.equal(modelFor('Kitchen (Other)', []), null);
});
