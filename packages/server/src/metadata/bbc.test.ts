import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fetchBbc, parseBbcBroadcasts, parseBbcSegments } from './bbc.ts';

const sample = {
  data: [
    { segment_type: 'music', titles: { primary: 'Laurie Torres', secondary: 'notion 1' }, image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0bqcdzf.jpg', offset: { start: 4843, end: 5013, now_playing: true } },
    { segment_type: 'music', titles: { primary: 'Benitez y Valencia', secondary: 'Desesperacion' }, image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0other.jpg', offset: { start: 4627, end: 4843, now_playing: false } },
    { segment_type: 'speech', titles: { primary: 'Chat', secondary: null }, offset: { start: 4500, end: 4627, now_playing: false } },
  ],
};

test('the current track and the ones before it', () => {
  const np = parseBbcSegments(sample, 1000);
  assert.equal(np.title, 'Laurie Torres - notion 1');
  assert.equal(np.track?.artist, 'Laurie Torres');
  assert.equal(np.track?.cover, 'https://ichef.bbci.co.uk/images/ic/400x400/p0bqcdzf.jpg'); // different pictures: this one is real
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
    if (String(url).includes('segments')) asked = String(url);
    return new Response(JSON.stringify(String(url).includes('segments') ? sample : { error: 'no show feed' }));
  });
  assert.match(asked, /services\/bbc_6music\/segments\/latest/);
  assert.equal(ok.track?.title, 'notion 1');
  await assert.rejects(fetchBbc('x', async () => new Response('no', { status: 500 })), /answered 500/);
});

test('the same picture on every track is the BBC\'s default, so no cover is shown', () => {
  const same = { image_url: 'https://ichef.bbci.co.uk/images/ic/{recipe}/p0bqcdzf.jpg' };
  const np = parseBbcSegments(
    {
      data: [
        { segment_type: 'music', titles: { primary: 'A', secondary: 'a' }, ...same, offset: { start: 10, end: 20, now_playing: true } },
        { segment_type: 'music', titles: { primary: 'B', secondary: 'b' }, ...same, offset: { start: 0, end: 10, now_playing: false } },
      ],
    },
    5,
  );
  assert.equal(np.track?.cover, '');
  assert.equal(np.previous[0]?.cover, '');
});

const shows = { data: [{ start: '2026-11-30T00:00:00Z', end: '2026-11-30T03:00:00Z', titles: { primary: "Guy Garvey's Finest Hour", secondary: 'This is the Kit' } }, { start: '2026-11-30T03:00:00Z', end: '2026-11-30T04:00:00Z', titles: { primary: 'The 6 Music Playlist' } }] };
const at = (iso: string) => Date.parse(iso) / 1000;

test('the show on air is picked by time, and its name is shown between tracks', () => {
  assert.equal(parseBbcBroadcasts(shows, at('2026-11-30T00:10:00Z'))?.title, "Guy Garvey's Finest Hour");
  assert.equal(parseBbcBroadcasts(shows, at('2026-11-30T03:30:00Z'))?.title, 'The 6 Music Playlist');
  assert.equal(parseBbcBroadcasts(shows, at('2026-11-30T09:00:00Z')), null);
  const gap = parseBbcSegments({ data: [{ segment_type: 'music', titles: { primary: 'A', secondary: 'a' }, offset: { start: 0, end: 10, now_playing: false } }] }, at('2026-11-30T00:10:00Z'), shows);
  assert.equal(gap.track, null);
  assert.equal(gap.title, "Guy Garvey's Finest Hour");
  assert.equal(gap.programme?.title, "Guy Garvey's Finest Hour");
});
