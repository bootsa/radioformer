import type { Station } from './station.ts';

export interface FolderGroup {
  /** The folder's name; empty for stations that are in no folder. */
  name: string;
  stations: Station[];
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/**
 * Stations grouped by folder for the stations page: unfiled stations first (they are listed directly under
 * "Radio stations" on the radio), then the folders by name. `extra` names folders that have no station yet.
 */
export function groupByFolder(stations: Station[], extra: string[] = []): FolderGroup[] {
  const groups = new Map<string, Station[]>([['', []]]);
  for (const name of extra) if (name.trim() && !groups.has(name)) groups.set(name, []);
  for (const s of stations) {
    const list = groups.get(s.collection) ?? [];
    list.push(s);
    groups.set(s.collection, list);
  }
  return [...groups.entries()]
    .map(([name, list]) => ({ name, stations: [...list].sort((a, b) => byName(a.name, b.name)) }))
    .sort((a, b) => (a.name === '' ? -1 : b.name === '' ? 1 : byName(a.name, b.name)));
}

/** A station's data with another folder, ready to save. */
export function inFolder(s: Station, collection: string): Omit<Station, 'id'> {
  const { id: _id, ...rest } = s;
  return { ...rest, collection: collection.trim().slice(0, 100) };
}
