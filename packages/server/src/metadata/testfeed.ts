import type { NowPlaying } from '@radioformer/core';

/**
 * A feed for finding out what a radio's display can show. It has no real source: the title changes by itself every
 * `PAGE_SECONDS`, cycling through candidate characters, so someone watching the display can report what each does.
 *   test:lines    different characters that might start a new line
 *   test:charset  pages of letters and symbols from many alphabets
 */
export const PAGE_SECONDS = 10;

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

export function testFeed(kind: string, nowSec = Math.floor(Date.now() / 1000)): NowPlaying {
  return { title: page(kind === 'charset' ? 'charset' : 'lines', nowSec), track: null, programme: null, previous: [], next: null, fetchedAt: nowSec };
}
