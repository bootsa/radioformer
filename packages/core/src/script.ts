/**
 * "Script" stations: the title is not taken from a feed but written by hand, for finding out what a display does with
 * certain text. The station's title format holds the pages, separated by a line containing only `---`; the metadata
 * source `script:N` shows each page for N seconds. The text is sent as written (escapes below are the only change).
 */
export const SCRIPT_SOURCE = /^script:(\d{1,4})$/;

/** `\n \r \t \f \v \\`, `\xHH`, `\uHHHH` and `\u{H...}` become the character they name. */
export function unescapeScript(text: string): string {
  return text.replace(/\\(?:u\{([0-9a-fA-F]{1,6})\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|([nrtfv\\]))/g, (m, long: string, u4: string, x2: string, c: string) => {
    if (c) return { n: '\n', r: '\r', t: '\t', f: '\f', v: '\v', '\\': '\\' }[c] ?? m;
    const cp = parseInt(long ?? u4 ?? x2, 16);
    return cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  });
}

/** The pages of a script, escapes resolved. A script without a separator has one page. */
export function scriptPages(text: string): string[] {
  const pages: string[][] = [[]];
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (line.trim() === '---') pages.push([]);
    else pages[pages.length - 1]!.push(line);
  }
  const out = pages.map((p) => unescapeScript(p.join('\n'))).filter((p) => p !== '');
  return out.length > 0 ? out : [''];
}

/** The page to show at a given time (it changes every `secondsPerPage`). */
export function scriptPage(text: string, nowSec: number, secondsPerPage: number): string {
  const pages = scriptPages(text);
  return pages[Math.floor(nowSec / Math.max(1, secondsPerPage)) % pages.length]!;
}
