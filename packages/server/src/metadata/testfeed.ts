import type { NowPlaying } from '@radioformer/core';

/**
 * A feed for finding out what a radio's display can show. It has no real source: the title changes by itself every
 * `PAGE_SECONDS`, cycling through candidate characters, so someone watching the display can report what each does.
 *   test:lines    different characters that might start a new line
 *   test:charset  pages of letters and symbols from many alphabets
 *   test:charsetall all of those pages in one title that never changes, followed by numbered ruler lines (finds the longest title a display shows)
 *   test:charset5 several of those pages at a time (4 groups), one per line, changing every `LONG_PAGE_SECONDS` (for text that scrolls)
 */
export const PAGE_SECONDS = 10;
export const LONG_PAGE_SECONDS = 30;

const ONE = 'LINE-ONE';
const TWO = 'LINE-TWO';

const LINES: [string, string][] = [
  ['LF (0x0A)', '\n'],
  ['CR (0x0D)', '\r'],
  ['CR LF', '\r\n'],
  ['LF LF (blank line)', '\n\n'],
  ['VT (0x0B)', '\v'],
  ['FF (0x0C)', '\f'],
  ['NEL U+0085', '\u0085'],
  ['LINE SEP U+2028', ' '],
  ['PARA SEP U+2029', ' '],
  ['entity &#10;', '&#10;'],
  ['entity &#13;&#10;', '&#13;&#10;'],
  ['entity &#x0A;', '&#x0A;'],
  ['html <br>', '<br>'],
  ['html <br/>', '<br/>'],
  ['text \\n', '\\n'],
  ['text \\r\\n', '\\r\\n'],
  ['percent %0A', '%0A'],
  ['tab (0x09)', '\t'],
  ['40 spaces', ' '.repeat(40)],
  ['25 no-break spaces', ' '.repeat(25)],
  ['em spaces', ' '.repeat(20)],
  ['slash /', ' / '],
  ['pipe |', ' | '],
];

const CHARSET: [string, string][] = [
  ['ASCII upper+digits', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789'],
  ['ASCII lower', 'abcdefghijklmnopqrstuvwxyz'],
  ['ASCII punctuation', '!"#$%&()*+,-./:<=>?@[\\]^_`{|}~'],
  ['Latin-1 upper', 'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝÞß'],
  ['Latin-1 lower', 'àáâãäåæçèéêëìíîïðñòóôõöøùúûüýþÿ'],
  ['Latin-1 symbols', '¡¢£¤¥¦§¨©ª«¬®¯°±²³´µ¶·¸¹º»¼½¾¿×÷'],
  ['Latin Ext-A', 'ĀāĂăĄąĆćČčĎďĐđĒēĘęĚěĞğİıŁłŃńŇňŐőŒœŘřŚśŞşŠšŢţŤťŮůŰűŹźŻżŽž'],
  ['Punctuation', '‘ ’ ‚ “ ” „ – — … • ‹ › € ™ ‰ ′ ″'],
  ['Greek', 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ αβγδεζηθικλμνξοπρστυφχψω'],
  ['Cyrillic', 'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ абвгдежзийклмнопрстуфхцчшщъыьэюя'],
  ['Arrows+symbols', '← ↑ → ↓ ↔ ♪ ♫ ♥ ★ ☆ ✓ ✗ ℃ № ¼ ½ ¾'],
  ['Emoji', '😀 🎵 🎶 📻 ❤ 👍'],
  ['Asian', '日本語 中文 한국어 ไทย'],
  ['Apostrophes', "straight ' curly ’ left ‘ grave ` acute ´"],
];

function page(kind: string, nowSec: number): string {
  const nowPage = Math.floor(nowSec / PAGE_SECONDS);
  if (kind === 'charset') {
    const i = nowPage % CHARSET.length;
    const [label, text] = CHARSET[i]!;
    return `${i + 1}/${CHARSET.length} ${label}: ${text}`;
  }
  const i = nowPage % LINES.length;
  const [label, sep] = LINES[i]!;
  return `${i + 1}/${LINES.length} ${label}: ${ONE}${sep}${TWO}`;
}

/** Which character pages go together (first and last, counting from 1). The first run of five is split in two. */
const GROUPS: [number, number][] = [
  [1, 3],
  [4, 5],
  [6, 10],
  [11, 14],
];

/** Some of the numbered pages of the character test, one per line. */
function group(nowSec: number): string {
  const g = Math.floor(nowSec / LONG_PAGE_SECONDS) % GROUPS.length;
  const [from, to] = GROUPS[g]!;
  const lines: string[] = [];
  for (let i = from - 1; i < Math.min(CHARSET.length, to); i++) {
    const [label, text] = CHARSET[i]!;
    lines.push(`${i + 1}/${CHARSET.length} ${label}: ${text}`);
  }
  return `Group ${g + 1}/${GROUPS.length}\n${lines.join('\n')}`;
}

/** The longest title the metadata format carries is 4080 bytes including `StreamTitle='...';`. */
export const MAX_TEST_TITLE_BYTES = 4000;

/** Every character page, one per line, then ruler lines `@0840 ----` whose number is the character position, up to the format's limit. */
export function allPages(): string {
  let text = `All ${CHARSET.length} pages`;
  CHARSET.forEach(([label, chars], i) => (text += `\n${i + 1}/${CHARSET.length} ${label}: ${chars}`));
  for (let n = 1; ; n++) {
    const line = `\n@${String([...text].length + 1).padStart(4, '0')} ${'-'.repeat(30)}`;
    if (Buffer.byteLength(text + line, 'utf8') > MAX_TEST_TITLE_BYTES) break;
    text += line;
  }
  return text;
}

export function testFeed(kind: string, nowSec = Math.floor(Date.now() / 1000)): NowPlaying {
  const title = kind === 'charsetall' ? allPages() : kind === 'charset5' ? group(nowSec) : page(kind === 'charset' ? 'charset' : 'lines', nowSec);
  return { title, track: null, programme: null, previous: [], next: null, fetchedAt: nowSec };
}
