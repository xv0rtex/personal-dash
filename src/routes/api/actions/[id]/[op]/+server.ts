// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { cancelAction, confirmAction, undoAction } from '#lib/server/actions.ts';
import { errMsg } from '#lib/server/http.ts';

export async function POST({ params }) {
	try {
		if (params.op === 'confirm') return json(await confirmAction(params.id));
		if (params.op === 'cancel') return json(cancelAction(params.id));
		if (params.op === 'undo') return json(await undoAction(params.id));
	} catch (e) {
		error(400, errMsg(e));
	}
	error(404, 'Operación desconocida');
}
