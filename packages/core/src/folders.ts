/** Groups nest: a group is a path such as `BBC/Local`. */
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
