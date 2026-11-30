import { hostnameFor } from '@radioformer/core';
import { startMdns } from './mdns.ts';
import { FSAPI_ST, UPNP_TYPES, rendererUuid, startSsdp, stableUuid } from './ssdp.ts';

/** Small stand-alone process (run with host networking) that makes the FSAPI face and the renderer face discoverable. */
const port = Number(process.env['SSDP_FSAPI_PORT'] ?? 8082);
const iface = process.env['SSDP_INTERFACE'] || undefined;
const speakerName = process.env['SSDP_SPEAKER_NAME'] ?? process.env['SSDP_NAME'] ?? '';
/** The server's own name on the network as <name>.local (the serverName setting), separate from the radio's name. */
let currentHost = speakerName;
const mdns = iface ? startMdns({ host: () => hostnameFor(currentHost), address: iface, interfaceAddress: iface, log: (x) => console.log(x) }) : null;

/** The speaker name can be changed on the settings page: it is asked for from the web service now and then. */
let currentName = speakerName;
const nameUrl = process.env['SSDP_NAME_URL'] ?? '';
async function refreshName() {
  if (!nameUrl) return;
  try {
    const j = (await (await fetch(nameUrl, { signal: AbortSignal.timeout(5000) })).json()) as { deviceName?: string; serverName?: string };
    if (j.deviceName) currentName = j.deviceName;
    if (j.serverName && j.serverName !== currentHost) {
      currentHost = j.serverName;
      mdns?.rename(); // the new name is announced, the old one withdrawn
    }
  } catch {
    /* the web service may be starting; keep the name we have */
  }
}
void refreshName();
setInterval(() => void refreshName(), 60_000).unref();

const fsapiOnPort80 = process.env['SSDP_FSAPI_ON_PORT_80'] === 'true';
const upnpPort = Number(process.env['SSDP_UPNP_PORT'] ?? 0);
const upnpRadio = Number(process.env['SSDP_UPNP_RADIO'] ?? 1);
const name = process.env['SSDP_NAME'] ?? 'radioformer-fsapi';
const uuid = process.env['SSDP_UUID'] ?? stableUuid(name);
const upnpUuid = process.env['SSDP_UPNP_UUID'] ?? rendererUuid(upnpRadio);

const upnpAds = upnpPort
  ? [`uuid:${upnpUuid}`, ...UPNP_TYPES].map((st) => ({ st, uuid: upnpUuid, location: (ip: string) => `http://${ip}:${upnpPort}/upnp/desc.xml`, server: 'Linux/6.0 UPnP/1.0 Radioformer/0.1' }))
  : [];

const s = startSsdp({
  uuid,
  multicast: true,
  ...(iface ? { interfaceAddress: iface, localAddress: iface } : {}),
  log: (m) => console.log(m),
  advertisements: [
    {
      st: FSAPI_ST,
      // like the radio itself: the control interface on port 80 (the front proxy hands /device and /fsapi to the face) and its speaker name
      location: (ip) => (fsapiOnPort80 ? `http://${ip}:80/device` : `http://${ip}:${port}/device`),
      server: 'FOS/1.0 UPnP/1.0 Jupiter/6.5',
      extraHeaders: () => ({ ...(currentName ? { 'SPEAKER-NAME': currentName } : {}), 'X-Update_Available': 'No' }),
    },
    ...upnpAds,
  ],
});
console.log(`advertising ${FSAPI_ST} as uuid:${uuid}, port ${port}`);
if (upnpPort) console.log(`advertising the media renderer as uuid:${upnpUuid}, port ${upnpPort}`);

const stop = async () => {
  await mdns?.close();
  await s.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
