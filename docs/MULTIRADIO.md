# More than one radio: one face per radio

Status: design, not built (2026-12-01). The directory side already works for any number of radios (each registers by
device id). The faces (what UNDOK, Music Assistant and Home Assistant see) are one virtual radio, tied to radio 1.

## Goal
Every registered radio that has a control address gets its own virtual player: its own name, UPnP identity and ports.
Pick the radio by picking the player, like any other speaker.

## What a face needs
- **Name**: the radio's own label with the face suffix, or a per-radio override (stored on the radio row).
- **Identity**: UUID derived from the radio id (`rendererUuid(radioId)` already does this); MAC and radio id values the
  face reports must not equal the real radio's (UNDOK merged the two entries when they matched; see DECISIONS).
- **Ports**: FSAPI face and UPnP face each need a port. Plan: a port block per radio from the front door, e.g.
  radio N uses 8100+2N (FSAPI) and 8101+2N (UPnP); nginx on the front door maps them and SSDP announces them.
- **Discovery**: one SSDP/mDNS announcement set per face (the `ssdp` process takes a list of faces, read from the
  server's face list API instead of environment variables).

## Steps
1. `GET /api/v1/faces`: list of faces with radio id, name, uuid and ports (computed from the radios table).
2. `startFacade`/`startUpnpFace` are started per radio and added or removed when a radio gets or loses a control address.
3. The `ssdp` process polls `/api/v1/faces` (as it already polls the name) and (re)announces.
4. The front door config (nginx) is generated from the same list; ports must be published on the `rf-lan` address.
5. Settings: per-radio name and a switch "show this radio as a player".

## Why it is not built yet
It needs a second real radio to test against, changes the front door compose file, and the identity rules are
fragile with UNDOK. Steph's DanceHall face stays exactly as it is until then.
