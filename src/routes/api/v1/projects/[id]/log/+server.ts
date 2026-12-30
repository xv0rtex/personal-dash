// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// POST { text } → apunta un avance en el diario del proyecto
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { addItem, getProject } from '#lib/server/projects.ts';

export const POST = v1('projects', async ({ params, request }) => {
	const p = getProject(Number(params.id));
	if (!p) throw new ApiError(404, 'Ese proyecto no existe');
	const b = await readBody(request);
	try {
		const it = addItem(p.id, 'log', String(b.text ?? ''));
		return { ok: true, entry: { id: it.id, text: it.text, at: new Date(it.created_at).toISOString() } };
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
});
