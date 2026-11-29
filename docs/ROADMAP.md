# Radioformer roadmap

Kept next to `DESIGN.md` and `DECISIONS.md`. Updated 2026-11-30. Items marked "waiting" need Steph (usually by the radio).

## Done (deployed)
XML directory with own stations; stream proxy with title cleaning and injection; metadata sources (Radio France, BBC); HLS-to-AAC re-streaming; web app (remote, stations page); FSAPI face with a menu position per app; UPnP renderer face; SSDP announcements; front door with its own LAN address (macvlan, 192.168.222.224, ports 80 and 8080); DNS redirect inside the same compose service; stations may carry an Airable id (fallback works if DNS is bypassed).

## In progress / waiting
- **UNDOK discovery** by IP and automatically (identity checks fixed 2026-11-29; waiting for Steph's retry).
- **6 Music with titles**: station "BBC Radio 6 Music (titles)" built and tested from the server; waiting for a test on the radio. If it plays, make it the main 6 Music and move Airable id 8785094880964608 over to it.

## Planned, in order
1. UPnP renderer checks with Music Assistant beyond the first cast (events, next track, volume).
2. Station editor extras: logo upload, per-station extra metadata (programme, next and previous track on the radio display, auto-scroll), title-format helper.
3. MQTT discovery so Home Assistant sees the radio natively.
4. Optional AirPlay (no true multi-room sync).
5. Storage backend interface and the users and slots data shape (`source`, `sourceRef`, `kind`).
6. **Metadata watcher** (new, requested by Steph 2026-11-29), see below.
7. Update `DESIGN.md` for the front door, HLS source and metadata watcher.

## Small open items
Occasional "Re-connecting..." delay in Home Assistant after a preset change; hiding the real radio from Home Assistant (needs router-level blocking); optional silent-preset check; character-set test station; rotate the Coolify token; delete the stopped RadioAPI service (needs Steph's yes: it also deletes its data folder); the `ssdp` container shows "unhealthy" (health check looks at the wrong thing); a hostname for the front door without `+` (rename the device in the FritzBox).

## Metadata watcher (not built yet; build only when Steph says so)
**Idea:** a component that watches now-playing metadata (artist, title, album, station, programme and so on, from the metadata sources and from what a radio reports) and ties **actions** to certain metadata through **rules**.

**Examples (illustrative):** a favourite artist comes on, so send a notification; a particular programme starts, so switch to that station; a track plays, so add it to a "heard on 6 Music" list; the title contains "news", so lower the volume.

**Where it fits:** the metadata hub already polls feeds once per feed and only while someone listens. The watcher would subscribe to the same updates. It also needs to watch stations nobody is listening to, so a rule may keep a feed alive.

**Open questions for Steph**
1. Which actions first: webhook, Home Assistant (event, service call or MQTT), Telegram or another messenger, switching station on the radio, a log or playlist of tracks, an email?
2. Rule format: simple fields in the web app (field, "contains" or "equals" or regular expression, action), a text file (YAML), or both?
3. Scope of a rule: one station, any station, or only the station the radio is playing?
4. Quiet hours, rate limits (do not notify twice for the same track), and a test button that replays a rule against the latest track.
5. Who may create rules once there are several users (ties in with per-user slots)?
6. Should rules be able to act on the radio (volume, mode, preset) or only notify? Acting on the radio needs the same care as other hardware changes.

**Suggested first version:** rules stored in SQLite and edited on a "Rules" page; fields `station` (optional), `field`, `match` (contains or regular expression), `action` (webhook or Home Assistant event), `cooldown`; one webhook action; a test button. Everything else added later.
