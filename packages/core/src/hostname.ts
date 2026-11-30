/**
 * A name for the network: the radio's name as a host name ("Dancehall+" becomes "dancehall-plus", so
 * `http://dancehall-plus.local/`). Lower case; letters, digits and single hyphens; at most 63 characters.
 */
export function hostnameFor(name: string): string {
  const ascii = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\+/g, '-plus-')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/g, '');
  return ascii;
}
