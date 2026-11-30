import { z } from 'zod';

/** How the radio reaches a station's audio (see docs/DESIGN.md, section 5). */
export const ProxyMode = z.enum(['direct', 'proxy', 'auto']);
export type ProxyMode = z.infer<typeof ProxyMode>;

/** What is stored and sent about a station. Lists hold several values: a station can have more than one country, language, place, tag or group. */
export const StationFields = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1).max(200),
  streamUrl: z.url({ protocol: /^https?$/ }),
  logoId: z.number().int().positive().nullable().default(null),
  description: z.string().max(1000).default(''),
  /** Two-letter country codes ("GB"). */
  countries: z.array(z.string().max(2)).max(20).default([]),
  /** Where the station is, in words (a city or region, "United Kingdom > England"). */
  locations: z.array(z.string().max(100)).max(20).default([]),
  /** Language codes ("en", "pt"). */
  languages: z.array(z.string().max(40)).max(20).default([]),
  /** Tags are paths: `news/international/economic` is below `news/international`, which is below `news`. */
  tags: z.array(z.string().max(100)).max(50).default([]),
  transformer: z.string().max(40).default('none'),
  proxyMode: ProxyMode.default('auto'),
  /**
   * Groups the station is in: a group is a tag with a path (`BBC`, `Kitchen/Morning`), shown as a folder on the radio and
   * in the web app. A station can be in several, and in none.
   */
  groups: z.array(z.string().max(100)).max(20).default([]),
  /**
   * How the title shown on the radio is put together when a metadata source is set, e.g.
   * `{artist} - {title}[ · On air: {programme}][ · Next: {next}]`. Empty means "Artist - Title".
   */
  titleTemplate: z.string().max(5000).default(''),
  /**
   * The id this station has in the radio's original directory (Airable), when it is a counterpart of one.
   * The radio is shown this id, so presets keep working if Radioformer's DNS is ever bypassed. Empty means none.
   */
  directoryId: z.string().regex(/^\d{10,19}$|^$/).default(''),
  /** Where titles come from when the stream has none, e.g. `radiofrance:7`; empty means the stream's own. */
  metadataSource: z.string().regex(/^[a-z]{2,20}:[A-Za-z0-9_-]{1,30}$|^$/).default(''),
});
export type Station = z.infer<typeof StationFields>;

const one = (v: unknown): string[] | undefined => (typeof v === 'string' ? (v.trim() ? [v.trim()] : []) : undefined);

/** Accepts the older single-value fields (`country`, `language`, `location`, `collection`) as one-item lists. */
function legacy(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const o: Record<string, unknown> = { ...input };
  for (const [old, now] of [['country', 'countries'], ['language', 'languages'], ['location', 'locations'], ['collection', 'groups']] as const) {
    if (old in o) {
      if (o[now] === undefined) o[now] = one(o[old]) ?? [];
      delete o[old];
    }
  }
  return o;
}

export const Station = z.preprocess(legacy, StationFields);
/** A station without its id, as sent to create or change one. */
export const NewStation = z.preprocess(legacy, StationFields.omit({ id: true }));
export type NewStation = z.infer<typeof NewStation>;

/** Trims, drops empty and repeated values, upper-cases country codes and tidies group paths. */
export function normalizeStation<T extends Pick<Station, 'countries' | 'languages' | 'locations' | 'tags' | 'groups'>>(s: T): T {
  const uniq = (list: string[], f: (v: string) => string = (v) => v) => [...new Set(list.map((v) => f(v.trim())).filter(Boolean))];
  const group = (v: string) => v.split('/').map((p) => p.trim()).filter(Boolean).join('/').slice(0, 100);
  /** A tag path: written with / or \\, lower case. */
  const tag = (v: string) => group(v.replace(/\\/g, '/').toLowerCase());
  return { ...s, countries: uniq(s.countries, (v) => v.toUpperCase()), languages: uniq(s.languages, (v) => v.toLowerCase()), locations: uniq(s.locations), tags: uniq(s.tags, tag), groups: uniq(s.groups, group) };
}

/** The lists of a station that can be edited in bulk. */
export const LIST_FIELDS = ['countries', 'languages', 'locations', 'tags', 'groups'] as const;
export type ListField = (typeof LIST_FIELDS)[number];

/** Adds and removes values, or replaces the whole list (`set`). */
export function editList(list: string[], edit: { add?: string[] | undefined; remove?: string[] | undefined; set?: string[] | undefined }): string[] {
  if (edit.set) return [...edit.set];
  const removed = new Set(edit.remove ?? []);
  return [...new Set([...list.filter((v) => !removed.has(v)), ...(edit.add ?? [])])];
}
