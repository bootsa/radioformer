import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { test } from 'node:test';
import { buildAnswer, parseQuestions, startMdns } from './mdns.ts';

/** A question as a phone sends it: "what is the A record of <name>?" */
function question(name: string, type = 1, unicast = false): Buffer {
  const head = Buffer.alloc(12);
  head.writeUInt16BE(1, 4);
  const labels = Buffer.concat(name.split('.').flatMap((l) => [Buffer.from([l.length]), Buffer.from(l)]).concat(Buffer.from([0])));
  const tail = Buffer.alloc(4);
  tail.writeUInt16BE(type, 0);
  tail.writeUInt16BE(unicast ? 0x8001 : 1, 2);
  return Buffer.concat([head, labels, tail]);
}

test('questions are read, answers are not mistaken for them', () => {
  assert.deepEqual(parseQuestions(question('Prancehall.local')), [{ name: 'prancehall.local', type: 1, unicast: false }]);
  assert.deepEqual(parseQuestions(question('x.local', 255, true)), [{ name: 'x.local', type: 255, unicast: true }]);
  assert.deepEqual(parseQuestions(buildAnswer('x.local', '10.0.0.1')), []); // our own answers are ignored
  assert.deepEqual(parseQuestions(Buffer.from([1, 2, 3])), []);
});

test('an answer carries the name, the address and the time to live', () => {
  const a = buildAnswer('prancehall.local', '192.168.222.224', 120);
  assert.equal(a.readUInt16BE(2), 0x8400);
  assert.equal(a.readUInt16BE(6), 1);
  assert.equal(a.subarray(13, 23).toString(), 'prancehall');
  assert.deepEqual([...a.subarray(a.length - 4)], [192, 168, 222, 224]);
  const ttlOf = (b: Buffer) => b.readUInt32BE(b.length - 10); // the time to live sits just before the 2-byte length and the 4-byte address
  assert.equal(ttlOf(a), 120);
  assert.equal(ttlOf(buildAnswer('x.local', '10.0.0.1', 0)), 0); // a ttl of 0 withdraws the name
});

async function ask(port: number, name: string, unicast: boolean): Promise<Buffer[]> {
  const client = dgram.createSocket('udp4');
  const got: Buffer[] = [];
  client.on('message', (m) => got.push(m));
  await new Promise<void>((r) => client.bind(0, '127.0.0.1', r));
  client.send(question(name, 1, unicast), port, '127.0.0.1');
  await new Promise((r) => setTimeout(r, 300));
  client.close();
  return got;
}

test('the responder answers questions for its name only, and follows a rename', async () => {
  const port = 45300 + Math.floor(Math.random() * 500);
  let host = 'prancehall';
  const m = startMdns({ host: () => host, address: '192.168.222.224', port, multicast: false });
  await new Promise((r) => setTimeout(r, 100));
  try {
    const hit = await ask(port, 'prancehall.local', true);
    assert.equal(hit.length, 1);
    assert.deepEqual([...hit[0]!.subarray(hit[0]!.length - 4)], [192, 168, 222, 224]);
    assert.equal((await ask(port, 'someone-else.local', true)).length, 0);
    host = 'dancehall-plus';
    m.rename();
    assert.equal((await ask(port, 'prancehall.local', true)).length, 0);
    assert.equal((await ask(port, 'dancehall-plus.local', true)).length, 1);
    host = '';
    assert.equal((await ask(port, 'dancehall-plus.local', true)).length, 0); // no name, no answers
  } finally {
    await m.close();
  }
});
