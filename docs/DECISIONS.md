# Decisions taken without asking

Choices made while Steph was away; each is easy to change. Newest last.

| # | Date | Decision | Alternative | How to change |
|---|---|---|---|---|
| D1 | 2026-11-24 | UPnP renderer lives in `packages/server/src/upnp`, not its own package | New package `@radioformer/upnp` | Move the folder; needs a lockfile and Dockerfile change |
| D2 | 2026-11-24 | Renderer forwards to the radio's own renderer (proxy) instead of playing audio itself | Radioformer fetches the stream and re-serves it | Replace `#control` in `renderer.ts` |
| D3 | 2026-11-24 | A cast switches the radio on and into the mode whose label matches "music player" | Do nothing and let the app fail | `UPNP_FACE_MODE`, or drop `prepare` |
| D4 | 2026-11-29 | Track details (title, artist, picture) are passed to the radio (earlier they were blanked, and the radio then showed the stream address). Reversible | Blank them | `UPNP_FACE_METADATA=blank` |
| D5 | 2026-11-24 | Event subscriptions to the radio are shared and relayed; callbacks use `UPNP_FACE_PUBLIC_URL` | Each app subscribes to the radio directly | `#subscription` |
| D6 | 2026-11-24 | The renderer's name is `Dancehall+` (`UPNP_FACE_NAME`), identity derived from the radio id | Another name | Environment variable in `rf.yml` |
| D7 | 2026-11-24 | Airable ids stored in a separate `directory_id` column; our own station id stays small | Use the Airable id as the primary key | Migration 7 and `stationItem` |
| D8 | 2026-11-24 | Matching to Airable stations is by name search with a human choosing | Automatic matching | Stations page |
| D9 | 2026-11-24 | Directory searches use an all-zero device id so no radio is identified to the service | Use the radio's id | `SEARCH_DEVICE` in `directory.ts` |
| D10 | 2026-11-24 | The stopped RadioAPI service is kept (not deleted) for now | Delete it | Coolify, FAMILY, radioapi |
| D11 | 2026-12-01 | Podcast feeds are parsed by a small hand-written RSS/OPML reader in core, not an XML library (no new dependency while the lockfile cannot be regenerated on the build machine) | `fast-xml-parser` | Replace `parseFeed` in `packages/core/src/podcast.ts` |
| D12 | 2026-12-01 | Episodes reach the radio as station-like items with ids from 100 000 000 up (`EPISODE_ID_BASE`), so they cannot clash with stations and need no new radio protocol | Separate podcast browse protocol | `episodeItem` in `protocol-xml` |
| D13 | 2026-12-01 | Episode audio goes through our own `/e/:id` proxy (radios cannot always follow redirects or https; ranges are passed on) | Give the radio the original address | `episodeItem` `StationUrl` |
| D14 | 2026-12-01 | PinePods and gpodder subscriptions come in by OPML import first (both export it); direct sync is a later step | Sync through the gpodder protocol now | Roadmap item |
| D15 | 2026-12-01 | Feeds are refreshed every 30 minutes while the server runs and keep the newest 100 episodes | Longer history | `REFRESH_MS`, `keep` in `podcasts.ts` and `library.ts` |
| D16 | 2026-12-01 | Multi-user v1: users are named, each with a random token (only its SHA-256 is stored; shown once at creation); the admin token stays the key to stations and settings; users only manage their own favourites | Full roles and per-user permissions | `auth.ts`, `users` routes in `app.ts` |
| D17 | 2026-12-01 | A radio belongs to at most one user (`radio.user_id`); that user's favourites show as a "Favourites" folder on that radio (radios identify themselves by device id, not by person) | Per-station or per-preset assignment | Settings, Users, "Whose radio is it?" |
| D18 | 2026-12-01 | A user's session cookie is signed with the admin token and the user's token hash, so making a new token ends their sessions | Server-side session table | `userSessionValue` in `auth.ts` |
