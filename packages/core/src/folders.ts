import type { Station } from './station.ts';

/** Folders nest: the station's `collection` is a path such as `UK/BBC`. */
export const FOLDER_SEPARATOR = '/';

/** "UK / BBC /" becomes "UK/BBC": segments trimmed, empty ones dropped, at most 100 characters. */
export function normalizeFolder(path: string): string {
  const joined = path
    .split(FOLDER_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(FOLDER_SEPARATOR);
  return joined.slice(0, 100).split(FOLDER_SEPARATOR).map((s) => s.trim()).filter(Boolean).join(FOLDER_SEPARATOR);
}

/** The folder a folder is in ("UK/BBC" is in "UK"; a top-level folder is in "", the top). */
export const folderParent = (path: string): string => (path.includes(FOLDER_SEPARATOR) ? path.slice(0, path.lastIndexOf(FOLDER_SEPARATOR)) : '');
/** The last part of a folder's path. */
export const folderName = (path: string): string => path.slice(path.lastIndexOf(FOLDER_SEPARATOR) + 1);
/** The first part of a folder's path (the top-level folder it belongs to). */
export const topFolder = (path: string): string => path.split(FOLDER_SEPARATOR)[0] ?? '';
/** Is `path` the folder itself or somewhere below it? (The top, "", contains everything.) */
export const isInside = (path: string, folder: string): boolean => folder === '' || path === folder || path.startsWith(folder + FOLDER_SEPARATOR);

/** Where a folder path ends up when the folder `from` is moved (or renamed) to `to`. */
export function movedFolderPath(path: string, from: string, to: string): string {
  if (!isInside(path, from) || from === '') return path;
  return normalizeFolder(to + FOLDER_SEPARATOR + path.slice(from.length));
}

export interface FolderNode {
  /** Full path, empty for the top. */
  path: string;
  /** Last part of the path. */
  name: string;
  folders: FolderNode[];
  /** Stations directly in this folder. */
  stations: Station[];
  /** Stations in this folder and everything below it. */
  total: number;
}

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });

/**
 * The stations as a tree of folders for the stations page. The top node holds the stations that are in no folder (on
 * the radio they are listed directly in the station list). `extra` names folders that have no station yet.
 * `hidden(path)` leaves out a folder (and what is in it).
 */
export function buildFolderTree(stations: Station[], extra: string[] = [], hidden: (path: string) => boolean = () => false): FolderNode {
  const root: FolderNode = { path: '', name: '', folders: [], stations: [], total: 0 };
  const node = (path: string): FolderNode => {
    let at = root;
    let sofar = '';
    for (const part of path.split(FOLDER_SEPARATOR).filter(Boolean)) {
      sofar = sofar ? sofar + FOLDER_SEPARATOR + part : part;
      let next = at.folders.find((f) => f.name === part);
      if (!next) {
        next = { path: sofar, name: part, folders: [], stations: [], total: 0 };
        at.folders.push(next);
      }
      at = next;
    }
    return at;
  };
  for (const e of extra) {
    const p = normalizeFolder(e);
    if (p && !hidden(p)) node(p);
  }
  for (const s of stations) {
    const p = normalizeFolder(s.collection);
    if (!hidden(p) || p === '') node(p).stations.push(s);
  }
  const finish = (n: FolderNode): number => {
    n.stations.sort((a, b) => byName(a.name, b.name));
    n.folders.sort((a, b) => byName(a.name, b.name));
    n.total = n.stations.length + n.folders.reduce((sum, f) => sum + finish(f), 0);
    return n.total;
  };
  finish(root);
  return root;
}

/** A station's data with another folder, ready to save. */
export function inFolder(s: Station, collection: string): Omit<Station, 'id'> {
  const { id: _id, ...rest } = s;
  return { ...rest, collection: normalizeFolder(collection) };
}
