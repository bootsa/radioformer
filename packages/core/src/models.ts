import { z } from 'zod';
import { BUILTIN_RULES, type DisplayRules, type TitleLimit } from './display.ts';

/**
 * A radio model file: what is special about one kind of radio. It is a small JSON file that can be imported into the
 * server by file or by URL (see docs/MODELS.md). Several models can be in one file as an array.
 *
 * Example:
 *   { "id": "my-radio", "name": "My Radio", "match": "my radio",
 *     "display": { "base": "none", "deny": ["00B4"], "replace": { "–": "-" }, "maxChars": 120 } }
 */
const CodeRange = z.string().regex(/^(?:U\+)?[0-9a-f]{1,6}(?:-(?:U\+)?[0-9a-f]{1,6})?$/i, 'a code point such as 00B4 or a range such as 0100-017F');

export const ModelProfile = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,40}$/, 'lower case letters, digits and dashes'),
  name: z.string().trim().min(1).max(80),
  /** A regular expression (case does not matter) tested against a radio's label, e.g. "DanceHall (Roberts Stream 94i)". */
  match: z
    .string()
    .min(1)
    .max(200)
    .refine((m) => {
      try {
        new RegExp(m, 'i');
        return true;
      } catch {
        return false;
      }
    }, 'not a valid regular expression'),
  display: z.object({
    /** The built in model this one starts from: "stream94i" or "none" (everything is shown as it is). */
    base: z.enum(['stream94i', 'none']).default('none'),
    /** Code points (hex) the display draws in addition to the base. */
    allow: z.array(CodeRange).max(200).default([]),
    /** Code points (hex) the display does not draw, although the base does. */
    deny: z.array(CodeRange).max(200).default([]),
    /** Characters to swap for something the display draws: { "–": "-" }. */
    replace: z
      .record(z.string(), z.string().max(10))
      .refine((r) => Object.keys(r).every((k) => [...k].length === 1), 'each key must be a single character')
      .default({}),
    /** The most characters / UTF-8 bytes of a title the display shows (longer titles are cut with "..."). */
    maxChars: z.number().int().positive().optional(),
    maxBytes: z.number().int().positive().optional(),
    /** For the preview: the width of the text beside the picture in em, and the lines visible. */
    textWidthEm: z.number().min(4).max(60).default(11),
    maxLines: z.number().int().min(1).max(30).default(5),
  }),
  notes: z.string().max(2000).default(''),
});
export type ModelProfile = z.infer<typeof ModelProfile>;

/** A file holds one model or a list of them. */
export const ModelFile = z.union([ModelProfile, z.array(ModelProfile).min(1).max(50)]).transform((v) => (Array.isArray(v) ? v : [v]));

function parseRange(r: string): [number, number] {
  const [a = '', b = a] = r.replace(/U\+/gi, '').split('-');
  return [parseInt(a, 16), parseInt(b, 16)];
}

/** The model the Roberts Stream 94i needs (measured on the radio, see docs/DISPLAYS.md). */
export const BUILTIN_MODELS: ModelProfile[] = [
  {
    id: 'roberts-stream-94i',
    name: 'Roberts Stream 94i',
    match: 'stream\\s*94i',
    display: { base: 'stream94i', allow: [], deny: [], replace: {}, textWidthEm: 11, maxLines: 5 },
    notes: 'Draws ASCII, Latin-1 (not the acute accent), most of Latin Extended-A and the euro sign.',
  },
];

/** What a model needs to shorten and clean a title. */
export function rulesOf(model: ModelProfile): DisplayRules {
  const { base, allow, deny, replace, maxChars, maxBytes } = model.display;
  const b = BUILTIN_RULES[base];
  const allowed = allow.map(parseRange);
  const denied = deny.map(parseRange);
  const within = (cp: number, list: [number, number][]) => list.some(([lo, hi]) => cp >= lo && cp <= hi);
  const limit: TitleLimit = { chars: maxChars ?? b.limit.chars, bytes: maxBytes ?? b.limit.bytes };
  const changes = allowed.length > 0 || denied.length > 0 || Object.keys(replace).length > 0 || maxChars !== undefined || maxBytes !== undefined;
  return {
    supports: (cp) => !within(cp, denied) && (within(cp, allowed) || b.supports(cp)),
    replace,
    limit,
    ...(b.passthrough && !changes ? { passthrough: true } : {}),
  };
}

/** The first model whose pattern matches the radio's label; imported models are looked at before the built in ones. */
export function modelFor(label: string, imported: ModelProfile[]): ModelProfile | null {
  for (const m of [...imported, ...BUILTIN_MODELS]) if (new RegExp(m.match, 'i').test(label)) return m;
  return null;
}
