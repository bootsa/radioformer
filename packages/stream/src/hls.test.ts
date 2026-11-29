import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HlsAudio, demuxTsAudio, isHlsUrl, parseHlsPlaylist } from './hls.ts';

/** One 188-byte transport packet; short payloads are padded with an adaptation field. */
function packet(pid: number, pusi: boolean, payload: Buffer, counter: number): Buffer {
  const p = Buffer.alloc(188, 0xff);
  p[0] = 0x47;
  p[1] = (pusi ? 0x40 : 0) | (pid >> 8);
  p[2] = pid & 0xff;
  if (payload.length >= 184) {
    p[3] = 0x10 | (counter & 15);
    payload.copy(p, 4, 0, 184);
  } else {
    p[3] = 0x30 | (counter & 15);
    p[4] = 183 - payload.length;
    if (p[4] > 0) p[5] = 0;
    payload.copy(p, 188 - payload.length);
  }
  return p;
}

const PAT = Buffer.from([0x00, 0x00, 0xb0, 0x0d, 0x00, 0x01, 0xc1, 0x00, 0x00, 0x00, 0x01, 0xe1, 0x00, 0, 0, 0, 0]);
const PMT = Buffer.from([0x00, 0x02, 0xb0, 0x12, 0x00, 0x01, 0xc1, 0x00, 0x00, 0xe1, 0x01, 0xf0, 0x00, 0x0f, 0xe1, 0x01, 0xf0, 0x00, 0, 0, 0, 0]);

/** A segment with the given audio bytes in one PES, split over as many packets as needed. */
function segment(audio: Buffer): Buffer {
  const pes = Buffer.concat([Buffer.from([0, 0, 1, 0xc0, 0, 0, 0x80, 0x00, 0x00]), audio]);
  const packets = [packet(0, true, PAT, 0), packet(0x100, true, PMT, 0)];
  for (let i = 0, n = 0; i < pes.length; i += 184, n++) packets.push(packet(0x101, i === 0, pes.subarray(i, i + 184), n));
  return Buffer.concat(packets);
}

const adts = (n: number) => Buffer.from(Array.from({ length: n }, (_v, i) => (i * 7 + 3) & 0xff));

test('the audio comes out of a transport stream segment, whatever its size', () => {
  for (const size of [10, 175, 176, 500, 1000]) {
    const audio = adts(size);
    assert.deepEqual(demuxTsAudio(segment(audio)), audio, `size ${size}`);
  }
});

test('other streams in the segment are ignored', () => {
  const audio = adts(300);
  const other = packet(0x300, true, Buffer.from('not audio'), 0);
  assert.deepEqual(demuxTsAudio(Buffer.concat([segment(audio), other])), audio);
});

test('playlists: segments, sequence, master playlists', () => {
  const pl = parseHlsPlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:100\n#EXTINF:6.4,\na-100.ts\n#EXTINF:6.4,\nhttps://x.test/b-101.ts\n', 'https://h.test/live/x.m3u8');
  assert.equal(pl.mediaSequence, 100);
  assert.deepEqual(pl.segments, ['https://h.test/live/a-100.ts', 'https://x.test/b-101.ts']);
  const master = parseHlsPlaylist('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=96000\nlow.m3u8\n', 'https://h.test/m.m3u8');
  assert.deepEqual(master.variants, ['https://h.test/low.m3u8']);
  assert.equal(master.segments.length, 0);
  assert.equal(isHlsUrl('https://h.test/a/b.m3u8?x=1'), true);
  assert.equal(isHlsUrl('https://h.test/a/b.aac'), false);
});

test('a live stream is read segment by segment, from a little before the live edge', async () => {
  const a = adts(400);
  const b = adts(300);
  const c = adts(200);
  const asked: string[] = [];
  const files: Record<string, Buffer | string> = {
    'https://h.test/live.m3u8': '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:7\nseg7.ts\nseg8.ts\nseg9.ts\n#EXT-X-ENDLIST\n',
    'https://h.test/seg7.ts': segment(a),
    'https://h.test/seg8.ts': segment(b),
    'https://h.test/seg9.ts': segment(c),
  };
  const fetchImpl = (async (url: string) => {
    asked.push(url);
    const f = files[url];
    return f === undefined ? new Response('no', { status: 404 }) : new Response(typeof f === 'string' ? f : new Uint8Array(f));
  }) as unknown as typeof fetch;
  const chunks: Buffer[] = [];
  for await (const chunk of new HlsAudio('https://h.test/live.m3u8', { fetchImpl, startSegments: 2, pollMs: 10 })) chunks.push(chunk as Buffer);
  assert.deepEqual(Buffer.concat(chunks), Buffer.concat([b, c])); // two segments behind the edge: seg8 and seg9
  assert.ok(!asked.includes('https://h.test/seg7.ts'));
});

test('segments on another host are refused', async () => {
  const fetchImpl = (async (url: string) => (url.endsWith('.m3u8') ? new Response('#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:1\nhttps://evil.test/a.ts\n') : new Response('x'))) as unknown as typeof fetch;
  const s = new HlsAudio('https://h.test/live.m3u8', { fetchImpl, pollMs: 5 });
  await assert.rejects(async () => {
    for await (const _ of s) void _;
  }, /another host/);
});
