import { BUILTIN_MODELS, ModelFile, modelFor, rulesOf, type DisplayRules, type ModelProfile } from '@radioformer/core';
import { assertPublicUpstream } from './net-guard.ts';
import type { SqliteLibrary } from './library.ts';

const KEY = 'models';
const MAX_BYTES = 64 * 1024;

/** Radio model files imported into the server (kept in the settings table as one JSON list). */
export class ModelStore {
  readonly #library: SqliteLibrary;
  constructor(library: SqliteLibrary) {
    this.#library = library;
  }

  imported(): ModelProfile[] {
    const raw = this.#library.getSetting(KEY);
    if (!raw) return [];
    try {
      return ModelFile.parse(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  /** Adds models, replacing ones with the same id. Throws a message fit for the user when the data is not a model file. */
  add(data: unknown): ModelProfile[] {
    const parsed = ModelFile.safeParse(data);
    if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; '));
    const added = parsed.data;
    const kept = this.imported().filter((m) => !added.some((a) => a.id === m.id));
    this.#library.setSetting(KEY, JSON.stringify([...kept, ...added]));
    return added;
  }

  remove(id: string): boolean {
    const all = this.imported();
    const left = all.filter((m) => m.id !== id);
    if (left.length === all.length) return false;
    this.#library.setSetting(KEY, JSON.stringify(left));
    return true;
  }

  /** The model of a radio, found by its label. */
  forLabel(label: string): ModelProfile | null {
    return modelFor(label, this.imported());
  }

  /** How titles are cleaned for the radio at this address; null when the radio or its model is not known. */
  rulesForIp(ip: string): DisplayRules | null {
    const radio = this.#library.listRadios().find((r) => r.lastIp === ip);
    const model = radio ? this.forLabel(radio.label) : null;
    return model ? rulesOf(model) : null;
  }

  list(): { builtin: ModelProfile[]; imported: ModelProfile[] } {
    return { builtin: BUILTIN_MODELS, imported: this.imported() };
  }
}

/** Fetches a model file from a public address (http or https, up to 64 KB). */
export async function fetchModelFile(url: string, allowPrivate: boolean): Promise<unknown> {
  await assertPublicUpstream(url, allowPrivate);
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), redirect: 'error', headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`the address answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('the file is larger than 64 KB');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('the address did not return JSON');
  }
}
