// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { FEATURE_IDS, type FeatureId } from '#lib/features.ts';
import { features, setFeatures } from '#lib/server/features.ts';
import { body } from '#lib/server/http.ts';

/** Encender o apagar funciones: { id: true|false, … } */
export async function PUT({ request }) {
	const b = await body(request);
	const changes: Partial<Record<FeatureId, boolean>> = {};
	for (const id of FEATURE_IDS) if (typeof b[id] === 'boolean') changes[id] = b[id] as boolean;
	setFeatures(changes);
	return json(features());
}
