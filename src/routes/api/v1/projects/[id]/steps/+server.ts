// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Pasos de un proyecto.
//   POST  { text, due? } → añade un paso
//   PATCH { step_id, done?, text?, due? } → marca, renombra o pone fecha
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { addItem, getItem, getProject, updateItem } from '#lib/server/projects.ts';

const project = (raw: string) => {
	const p = getProject(Number(raw));
	if (!p) throw new ApiError(404, 'Ese proyecto no existe');
	return p;
};
const bad = (e: unknown) => new ApiError(400, e instanceof Error ? e.message : String(e));

export const POST = v1('projects', async ({ params, request }) => {
	const p = project(params.id!);
	const b = await readBody(request);
	try {
		const it = addItem(p.id, 'step', String(b.text ?? ''), typeof b.due === 'string' ? b.due : null);
		return { ok: true, step: { id: it.id, text: it.text, done: it.done, due: it.due } };
	} catch (e) {
		throw bad(e);
	}
});

export const PATCH = v1('projects', async ({ params, request }) => {
	const p = project(params.id!);
	const b = await readBody(request);
	const it = getItem(Number(b.step_id));
	if (!it || it.kind !== 'step' || it.project_id !== p.id) throw new ApiError(404, 'Ese paso no existe en este proyecto');
	try {
		const after = updateItem(it.id, {
			done: typeof b.done === 'boolean' ? b.done : undefined,
			text: typeof b.text === 'string' ? b.text : undefined,
			due: typeof b.due === 'string' || b.due === null ? (b.due as string | null) : undefined
		});
		const now = getProject(p.id)!;
		return { ok: true, step: { id: after.id, text: after.text, done: after.done, due: after.due }, steps_done: now.steps_done, steps_total: now.steps_total };
	} catch (e) {
		throw bad(e);
	}
});
