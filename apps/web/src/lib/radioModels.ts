import type { DisplayProfile } from '@radioformer/core';

/** What a radio's display can show, as far as we know. Add a model when its display has been looked at. */
export interface RadioModel {
	id: string;
	name: string;
	/** Width of the text beside the picture, in em (the radio uses a proportional font, so this is approximate). */
	textWidthEm: number;
	/** Lines of text visible beside the picture. */
	maxLines: number;
	match: RegExp;
	/** Which characters the display draws (titles are adjusted to them before they are sent). */
	profile: DisplayProfile;
}

export const RADIO_MODELS: RadioModel[] = [
	// measured from photos of the display: about 19 characters per line, 5 lines beside the picture
	{ id: 'roberts-stream-94i', name: 'Roberts Stream 94i', textWidthEm: 11, maxLines: 5, match: /stream\s*94i/i, profile: 'stream94i' }
];

/** Used for radios we have no measurements for; it assumes a display like the Stream 94i's. */
export const GENERIC_MODEL: RadioModel = { id: 'generic', name: 'Other radio', textWidthEm: 11, maxLines: 5, match: /./, profile: 'none' };

export interface RegisteredModel {
	key: string;
	name: string;
	model: RadioModel;
	/** Names of the radios of this model. */
	radios: string[];
}

/** "DanceHall (Roberts Stream 94i)" is the radio DanceHall of model Roberts Stream 94i. */
function split(label: string, id: number): { radio: string; model: string } {
	const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(label.trim());
	if (m) return { radio: m[1] || `Radio ${id}`, model: m[2]! };
	return { radio: label.trim() || `Radio ${id}`, model: label.trim() };
}

/** One entry per model among the registered radios, with the radios that have it. */
export function registeredModels(radios: { id: number; label: string }[]): RegisteredModel[] {
	const byKey = new Map<string, RegisteredModel>();
	for (const r of radios) {
		const { radio, model: modelName } = split(r.label, r.id);
		const model = RADIO_MODELS.find((m) => m.match.test(modelName)) ?? GENERIC_MODEL;
		const name = model === GENERIC_MODEL ? modelName || GENERIC_MODEL.name : model.name;
		const key = `${model.id}:${name}`;
		const entry = byKey.get(key) ?? { key, name, model, radios: [] };
		entry.radios.push(radio);
		byKey.set(key, entry);
	}
	return [...byKey.values()];
}
