/**
 * What a radio's display can show differs by model. A profile says which characters a model draws; anything else is
 * replaced by a look-alike (curly quotes become straight ones, Cyrillic is transliterated) instead of the "?" the radio
 * would draw. Profiles come from looking at the real display (see docs/DISPLAYS.md).
 */
export type DisplayProfile = 'stream94i' | 'none';

/** Roberts Stream 94i, tested 2026-11-30: ASCII, Latin-1 letters, most of Latin Extended-A, the euro sign. */
function supported94i(cp: number): boolean {
  if (cp === 0x0a) return true; // a line feed breaks the line (CR LF and form feed show nothing)
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp >= 0xa0 && cp <= 0xff) return cp !== 0xb4; // the acute accent is drawn as "?"
  if (cp >= 0x100 && cp <= 0x17f) return cp !== 0x110 && cp !== 0x162 && cp !== 0x163;
  return cp === 0x20ac;
}

const SUPPORTED: Record<DisplayProfile, (cp: number) => boolean> = { stream94i: supported94i, none: () => true };

/**
 * The most a display shows of a title. Measured on the Stream 94i with long test titles (2026-11-30): the text area holds
 * about 10 wrapped rows of 20 characters, and a title is cut after about 271 bytes of UTF-8 (accented letters count two).
 * Plain text stopped at 200 characters, accented text at 181 characters (271 bytes), a long mixed test at 240 characters.
 * The limits here are a little below that.
 */
export interface TitleLimit {
  chars: number;
  bytes: number;
}
export const TITLE_LIMIT: Record<DisplayProfile, TitleLimit> = {
  stream94i: { chars: 190, bytes: 265 },
  none: { chars: Infinity, bytes: Infinity },
};

const utf8 = (s: string): number => new TextEncoder().encode(s).length;

/** Shortens a title to the limit at a word (or line) boundary and marks the cut with "...". */
export function shortenTitle(text: string, limit: TitleLimit | number): string {
  const { chars: maxChars, bytes: maxBytes } = typeof limit === 'number' ? { chars: limit, bytes: Infinity } : limit;
  const all = [...text];
  if (all.length <= maxChars && utf8(text) <= maxBytes) return text;
  // room for the three dots, and for the bytes of everything kept
  let room = all.slice(0, Math.max(0, maxChars - 3));
  while (room.length > 0 && utf8(room.join('')) + 3 > maxBytes) room = room.slice(0, -1);
  let cut = room.length;
  for (let i = room.length - 1; i > room.length / 2; i--) {
    if (room[i] === ' ' || room[i] === '\n') {
      cut = i;
      break;
    }
  }
  return room.slice(0, cut).join('').replace(/[\s,;:.\-]+$/, '') + '...';
}

/** Characters that are not shown at all (joiners, variation selectors, byte order marks). */
const INVISIBLE = /[​-‍⁠︀-️﻿­]/u;

function replacement(ch: string, ok: (cp: number) => boolean): string {
  const direct = LOOKALIKE[ch] ?? CYRILLIC[ch] ?? GREEK[ch];
  if (direct !== undefined) return direct;
  // letters with marks: drop the mark ("Ţ" becomes "T"), then look the base letter up again
  const base = ch.normalize('NFD').replace(/\p{M}/gu, '');
  if (base !== ch && base !== '') {
    return [...base].map((b) => (ok(b.codePointAt(0)!) ? b : (LOOKALIKE[b] ?? CYRILLIC[b] ?? GREEK[b] ?? '?'))).join('');
  }
  return '?';
}

/** The text as a radio with this profile can show it. Line breaks are kept (as line feeds). */
export function toDisplayText(text: string, profile: DisplayProfile = 'stream94i'): string {
  if (profile === 'none') return text;
  const ok = SUPPORTED[profile];
  const lf = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let out = '';
  for (const ch of lf) {
    if (INVISIBLE.test(ch)) continue;
    const cp = ch.codePointAt(0)!;
    if (ch !== '\n' && (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) && LOOKALIKE[ch] === undefined) {
      out += ch === '\t' ? ' ' : ''; // other control characters are not shown
      continue;
    }
    if (ok(cp) && LOOKALIKE[ch] === undefined) out += ch;
    else if (ok(cp) && (ch === ' ' || ch === '«' || ch === '»')) out += LOOKALIKE[ch]; // drawn, but plainer is safer in titles
    else out += replacement(ch, ok);
  }
  return shortenTitle(out, TITLE_LIMIT[profile]);
}
