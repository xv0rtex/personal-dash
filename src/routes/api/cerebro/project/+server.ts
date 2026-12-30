// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cerebro: vincular a mano un proyecto del dashboard con su nota de wiki/proyectos (o desvincularlo)
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { cerebroActive, setProjectNote } from '#lib/server/cerebro.ts';

export async function PUT({ request }) {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible');
	const b = await body<{ id?: number; path?: string | null }>(request);
	if (!Number(b.id)) error(400, 'Falta el proyecto');
	try {
		setProjectNote(Number(b.id), b.path ? String(b.path) : null);
		return json({ ok: true });
	} catch (e) {
		error(400, e instanceof Error ? e.message : String(e));
	}
}
