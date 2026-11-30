import { countryName, languageName } from './filter.ts';
import { FOLDER_SEPARATOR, normalizeFolder } from './folders.ts';
import type { Station } from './station.ts';

/** What stations can be grouped by. `group` is the hand-made hierarchy; the others come from the station's data. */
export const GROUP_DIMS = ['group', 'country', 'language', 'tag', 'location'] as const;
export type GroupDim = (typeof GROUP_DIMS)[number];

export const DIM_LABEL: Record<GroupDim, string> = { group: 'Group', country: 'Country', language: 'Language', tag: 'Tag', location: 'Location' };
export const DIM_NONE: Record<GroupDim, string> = { group: 'Not in a group', country: 'No country', language: 'No language', tag: 'No tag', location: 'No location' };

/** The values a station has for a dimension (`group` gives the paths). */
export function valuesOf(s: Station, dim: GroupDim): string[] {
  switch (dim) {
    case 'group':
      return s.groups.map(normalizeFolder).filter(Boolean);
    case 'country':
      return s.countries;
    case 'language':
      return s.languages;
    case 'tag':
      return s.tags.map(normalizeFolder).filter(Boolean);
    case 'location':
      return s.locations;
  }
}

/** How a value is shown ("GB" as "United Kingdom"). */
export function valueLabel(dim: GroupDim, value: string): string {
  if (value === '') return DIM_NONE[dim];
  if (dim === 'country') return countryName(value);
  if (dim === 'language') return languageName(value);
  if (dim === 'group' || dim === 'tag') return value.slice(value.lastIndexOf(FOLDER_SEPARATOR) + 1);
  return value;
}

export interface GroupNode {
  /** Unique within the tree, for lists. */
  key: string;
  label: string;
  /** What this node stands for: dropping a station here gives it this value. Absent for the top. */
  dim?: GroupDim;
  /** The value of the dimension ("GB", "BBC/Local"); empty for the "none" bucket. */
  value?: string;
  children: GroupNode[];
  /** Stations directly in this node (when nothing below splits them further). */
  stations: Station[];
  /** Stations in this node and below, counted once each. */
  total: number;
}

const byLabel = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
export const byName = (a: Station, b: Station) => byLabel(a.name, b.name);

/**
 * The stations in a tree of groupings, for the stations page and the radio's Browse folders. `dims` lists the levels:
 * ['country', 'group'] gives country > group > stations. A station with several values appears under each of them.
 * `extraGroups` names groups with no station yet.
 */
export function buildGroupTree(stations: Station[], dims: GroupDim[], extraGroups: string[] = []): GroupNode {
  const make = (key: string, label: string, dim: GroupDim | undefined, value: string | undefined): GroupNode => ({ key, label, ...(dim ? { dim } : {}), ...(value !== undefined ? { value } : {}), children: [], stations: [], total: 0 });

  /** The nodes for the stations at one level and what is below them. */
  function level(list: Station[], rest: GroupDim[], parent: GroupNode, dim: GroupDim | undefined, extra: string[]) {
    if (!dim) {
      parent.stations = [...list].sort(byName);
      return;
    }
    if (dim === 'group' || dim === 'tag') {
      // hierarchy: a station is a direct member of each group (or tag path) it has; the others stay with the parent
      const nodes = new Map<string, GroupNode>();
      const node = (path: string): GroupNode => {
        let at = parent;
        let sofar = '';
        for (const part of path.split(FOLDER_SEPARATOR).filter(Boolean)) {
          sofar = sofar ? sofar + FOLDER_SEPARATOR + part : part;
          let next = nodes.get(sofar);
          if (!next) {
            next = make(`${parent.key}|${dim}:${sofar}`, part, dim, sofar);
            nodes.set(sofar, next);
            at.children.push(next);
          }
          at = next;
        }
        return at;
      };
      if (dim === 'group') for (const e of extra) if (normalizeFolder(e)) node(normalizeFolder(e));
      const direct = new Map<GroupNode, Station[]>([[parent, []]]);
      for (const s of list) {
        const paths = valuesOf(s, dim);
        for (const p of paths.length ? paths : ['']) {
          const n = p ? node(p) : parent;
          direct.set(n, [...(direct.get(n) ?? []), s]);
        }
      }
      // sub-groups first (sorted); what splits the stations further is added after them
      const sortKids = (n: GroupNode) => {
        n.children.sort((a, b) => byLabel(a.label, b.label));
        n.children.forEach(sortKids);
      };
      sortKids(parent);
      for (const [n, members] of direct) level(members, rest.slice(1), n, rest[0], []);
      return;
    }
    const buckets = new Map<string, Station[]>();
    for (const s of list) {
      const vs = valuesOf(s, dim);
      for (const v of vs.length ? vs : ['']) buckets.set(v, [...(buckets.get(v) ?? []), s]);
    }
    const kids = [...buckets.entries()].map(([v, members]) => {
      const n = make(`${parent.key}|${dim}:${v}`, valueLabel(dim, v), dim, v);
      level(members, rest.slice(1), n, rest[0], []);
      return n;
    });
    kids.sort((a, b) => (a.value === '' ? 1 : b.value === '' ? -1 : byLabel(a.label, b.label)));
    parent.children.push(...kids);
  }

  const root = make('', '', undefined, undefined);
  level(stations, dims.slice(1), root, dims[0], extraGroups);
  const finish = (n: GroupNode): Set<number> => {
    const ids = new Set<number>(n.stations.map((s) => s.id));
    for (const c of n.children) for (const id of finish(c)) ids.add(id);
    n.total = ids.size;
    return ids;
  };
  finish(root);
  return root;
}

/** The node reached by following `keys` (each the `key` of a child), or null. */
export function findNode(root: GroupNode, keys: string[]): GroupNode | null {
  let at: GroupNode | null = root;
  for (const k of keys) at = at?.children.find((c) => c.key === k) ?? null;
  return at;
}
