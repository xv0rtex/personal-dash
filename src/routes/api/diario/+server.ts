// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { diaryToday, diaryView, requireOpen } from '#lib/server/diario.ts';
import { errMsg } from '#lib/server/http.ts';

/** ?year=2027 */
export function GET({ locals, url }) {
	requireOpen(locals);
	const year = Number(url.searchParams.get('year') ?? diaryToday().slice(0, 4));
	if (!Number.isInteger(year) || year < 1900 || year > 2200) error(400, 'Año no válido');
	try {
		return json(diaryView(year));
	} catch (e) {
		error(500, errMsg(e));
	}
}

/** Sigues escribiendo: que no se cierre */
export function POST({ locals }) {
	requireOpen(locals);
	return json({ ok: true });
}
