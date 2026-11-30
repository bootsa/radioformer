import dgram from 'node:dgram';

/**
 * A small mDNS (Bonjour) responder: it answers the question "what is the address of <host>.local?" for one host
 * name, so the radio can be reached as `http://prancehall.local/` without any entry in the router.
 */

const GROUP = '224.0.0.251';
const PORT = 5353;

const TYPE_A = 1;
const TYPE_ANY = 255;

/** The names asked about in a DNS message, with the type and whether a direct (unicast) answer is wanted. */
export function parseQuestions(msg: Buffer): { name: string; type: number; unicast: boolean }[] {
  if (msg.length < 12) return [];
  const flags = msg.readUInt16BE(2);
  if (flags & 0x8000) return []; // a response, not a question
  const count = msg.readUInt16BE(4);
  const out: { name: string; type: number; unicast: boolean }[] = [];
  let at = 12;
  for (let i = 0; i < count; i++) {
    const labels: string[] = [];
    while (at < msg.length && msg[at] !== 0) {
      const len = msg[at]!;
      if (len & 0xc0) return out; // compressed names do not occur in questions we answer
      labels.push(msg.subarray(at + 1, at + 1 + len).toString('latin1'));
      at += 1 + len;
    }
    at += 1; // the end of the name
    if (at + 4 > msg.length) return out;
    out.push({ name: labels.join('.').toLowerCase(), type: msg.readUInt16BE(at), unicast: (msg.readUInt16BE(at + 2) & 0x8000) !== 0 });
    at += 4;
  }
  return out;
}

function encodeName(name: string): Buffer {
  const parts: Buffer[] = [];
  for (const label of name.split('.')) parts.push(Buffer.from([label.length]), Buffer.from(label, 'latin1'));
  parts.push(Buffer.from([0]));
  return Buffer.concat(parts);
}

/** An answer saying `host` (like "prancehall.local") is at `ip`; a ttl of 0 withdraws it. */
export function buildAnswer(host: string, ip: string, ttl = 120): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(0x8400, 2); // a response, and we are the authority
  header.writeUInt16BE(1, 6);
  const rr = Buffer.alloc(10);
  rr.writeUInt16BE(TYPE_A, 0);
  rr.writeUInt16BE(0x8001, 2); // class IN, with the "cache flush" bit
  rr.writeUInt32BE(ttl, 4);
  rr.writeUInt16BE(4, 8);
  return Buffer.concat([header, encodeName(host), rr, Buffer.from(ip.split('.').map(Number))]);
}

export interface MdnsOptions {
  /** The host name without ".local"; asked again at every question, so it can change. Empty: no answer. */
  host: () => string;
  /** The address the name stands for. */
  address: string;
  /** The network interface to join the group on (the address of one of its interfaces). */
  interfaceAddress?: string;
  /** Tests use another port and no multicast. */
  port?: number;
  multicast?: boolean;
  log?: (msg: string) => void;
}

export function startMdns(opts: MdnsOptions): { rename(): void; close(): Promise<void> } {
  const log = opts.log ?? (() => {});
  const port = opts.port ?? PORT;
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  let announced = '';

  const send = (host: string, ttl: number, to?: { address: string; port: number }) => {
    const msg = buildAnswer(`${host}.local`, opts.address, ttl);
    socket.send(msg, to?.port ?? port, to?.address ?? GROUP, (err) => err && log(`mdns send failed: ${String(err)}`));
  };

  /** Announces the current name (and withdraws the one before it, if it changed). */
  const rename = () => {
    const now = opts.host();
    if (now === announced) return;
    if (announced) send(announced, 0);
    announced = now;
    if (now) {
      send(now, 120);
      log(`mdns: ${now}.local is at ${opts.address}`);
    }
  };

  socket.on('message', (data, rinfo) => {
    const host = opts.host();
    if (!host) return;
    for (const q of parseQuestions(data)) {
      if (q.name === `${host}.local` && (q.type === TYPE_A || q.type === TYPE_ANY)) {
        send(host, 120, q.unicast ? { address: rinfo.address, port: rinfo.port } : undefined);
        return;
      }
    }
  });
  socket.on('error', (e) => log(`mdns socket error: ${String(e)}`));
  socket.bind(port, undefined, () => {
    if (opts.multicast !== false) {
      try {
        socket.addMembership(GROUP, opts.interfaceAddress);
        if (opts.interfaceAddress) socket.setMulticastInterface(opts.interfaceAddress);
        socket.setMulticastTTL(255);
      } catch (e) {
        log(`mdns: could not join the multicast group: ${String(e)}`);
      }
    }
    rename();
  });
  const timer = setInterval(rename, 30_000);
  timer.unref();

  return {
    rename,
    close: async () => {
      clearInterval(timer);
      if (announced) send(announced, 0);
      await new Promise<void>((r) => setTimeout(r, 50));
      socket.close();
    },
  };
}
