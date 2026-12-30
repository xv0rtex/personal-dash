// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { proposeNow } from '#lib/server/habit-plan.ts';
import { errMsg } from '#lib/server/http.ts';

// «Buscar huecos»: deja una propuesta con las sesiones que faltan (se contesta en /api/tars)
export async function POST({ params }) {
	try {
		return json({ id: (await proposeNow(Number(params.id))).id });
	} catch (e) {
		error(400, errMsg(e));
	}
}
