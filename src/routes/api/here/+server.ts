// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { forgetHere, here, setHere } from '#lib/server/whereami.ts';

// Dónde estás, para el tiempo. Contesta si el sitio ha cambiado (la página solo se recarga entonces).
export async function POST({ request }) {
	const { lat, lon } = await body<{ lat?: unknown; lon?: unknown }>(request);
	if (typeof lat !== 'number' || typeof lon !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) error(400, 'Ubicación no válida');
	const before = here()?.name;
	const place = setHere(lat, lon).name;
	return json({ place, changed: place !== before });
}

export async function DELETE() {
	forgetHere();
	return json({ ok: true });
}
