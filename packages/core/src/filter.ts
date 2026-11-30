import type { Station } from './station.ts';

/** What the stations page can filter by; an empty value means "any". */
export interface StationFilter {
  text: string;
  language: string;
  country: string;
  location: string;
  /** Stations must have every one of these tags. */
  tags: string[];
}

export const NO_FILTER: StationFilter = { text: '', language: '', country: '', location: '', tags: [] };

export const isFiltering = (f: StationFilter): boolean => Boolean(f.text.trim() || f.language || f.country || f.location || f.tags.length);

const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function matchesFilter(s: Station, f: StationFilter): boolean {
  if (f.language && !s.languages.includes(f.language)) return false;
  if (f.country && !s.countries.includes(f.country)) return false;
  if (f.location && !s.locations.includes(f.location)) return false;
  if (f.tags.some((t) => !s.tags.includes(t))) return false;
  const text = norm(f.text.trim());
  if (!text) return true;
  return text.split(/\s+/).every((word) => norm([s.name, s.description, ...s.groups, ...s.locations, ...s.languages, ...s.countries.map(countryName), ...s.tags].join(' ')).includes(word));
}

export interface Facets {
  languages: [string, number][];
  countries: [string, number][];
  locations: [string, number][];
  tags: [string, number][];
}

const count = (values: string[]): [string, number][] => {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { sensitivity: 'base' }));
};

/** The values that exist, with how many stations have each, for the filter lists and the radio's "Browse" folders. */
export function facets(stations: Station[]): Facets {
  return {
    languages: count(stations.flatMap((s) => s.languages)),
    countries: count(stations.flatMap((s) => s.countries)),
    locations: count(stations.flatMap((s) => s.locations)),
    tags: count(stations.flatMap((s) => s.tags)),
  };
}

function display(type: 'region' | 'language', code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type }).of(code) ?? code;
  } catch {
    return code;
  }
}
/** "GB" becomes "United Kingdom"; anything that is not a known code stays as it is. */
export const countryName = (code: string): string => (/^[A-Za-z]{2}$/.test(code) ? display('region', code.toUpperCase()) : code);
/** "pt" becomes "Portuguese". */
export const languageName = (code: string): string => (/^[A-Za-z]{2,3}(-[A-Za-z]{2})?$/.test(code) ? display('language', code) : code);
