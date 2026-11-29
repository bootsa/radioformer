import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchBbc, parseBbcSegments } from './bbc.ts';

const sample = {
  data: [
    { segment_type: 'music', titles: { primary: 'Laurie Torres', secondary: 'notion 1' }, image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0bqcdzf.jpg', offset: { start: 4843, end: 5013, now_playing: true } },
    { segment_type: 'music', titles: { primary: 'Benitez y Valencia', secondary: 'Desesperacion' }, image_url: null, offset: { start: 4627, end: 4843, now_playing: false } },
    { segment_type: 'speech', titles: { primary: 'Chat', secondary: null }, offset: { start: 4500, end: 4627, now_playing: false } },
  ],
};

test('the current track and the ones before it', () => {
  const np = parseBbcSegments(sample, 1000);
  assert.equal(np.title, 'Laurie Torres - notion 1');
  assert.equal(np.track?.artist, 'Laurie Torres');
  assert.equal(np.track?.cover, 'https://ichef.bbci.co.uk/images/ic/400x400/p0bqcdzf.jpg');
  assert.equal(np.track?.end, 1170); // an estimate: now plus the track's length
  assert.deepEqual(np.previous.map((t) => t.title), ['Desesperacion']);
});

test('nothing playing, or a broken answer, gives an empty title', () => {
  assert.equal(parseBbcSegments({ data: [] }, 1).title, '');
  assert.equal(parseBbcSegments(null, 1).track, null);
});

test('the feed address and errors', async () => {
  let asked = '';
  const ok = await fetchBbc('bbc_6music', async (url) => {
    asked = String(url);
    return new Response(JSON.stringify(sample));
  });
  assert.match(asked, /services\/bbc_6music\/segments\/latest/);
  assert.equal(ok.track?.title, 'notion 1');
  await assert.rejects(fetchBbc('x', async () => new Response('no', { status: 500 })), /answered 500/);
});
