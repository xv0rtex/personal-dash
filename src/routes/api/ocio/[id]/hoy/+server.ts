// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { planTonight } from '#lib/server/ocio.ts';

/** «Verla hoy»: al calendario, en el primer hueco de la noche */
export async function POST({ params }) {
	try {
		return json({ start: await planTonight(Number(params.id)) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
