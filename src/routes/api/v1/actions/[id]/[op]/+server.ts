// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// POST /api/v1/actions/{id}/confirm | cancel | undo → la acción tal como queda
import { ApiError, v1 } from '#lib/server/api-v1.ts';
import { cancelAction, confirmAction, undoAction } from '#lib/server/actions.ts';

export const POST = v1('chat', async ({ params }) => {
	try {
		if (params.op === 'confirm') return confirmAction(params.id!);
		if (params.op === 'cancel') return cancelAction(params.id!);
		if (params.op === 'undo') return undoAction(params.id!);
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
	throw new ApiError(404, 'Operación desconocida: confirm, cancel o undo');
});
