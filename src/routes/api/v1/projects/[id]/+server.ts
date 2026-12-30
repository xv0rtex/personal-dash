// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Un proyecto.
//   GET   → proyecto + pasos + últimos apuntes del diario + avisos pendientes
//   PATCH { status?, next_step?, title?, area?, due_date? }
import { ApiError, readBody, v1 } from '#lib/server/api-v1.ts';
import { compactProject } from '#lib/server/api-v1-projects.ts';
import { getProject, listItems, listReminders, updateProject } from '#lib/server/projects.ts';

function projectOr404(raw: string) {
	const id = Number(raw);
	const p = Number.isInteger(id) ? getProject(id) : null;
	if (!p) throw new ApiError(404, 'Ese proyecto no existe');
	return p;
}

export const GET = v1('projects', ({ params }) => {
	const p = projectOr404(params.id!);
	const { steps, log } = listItems(p.id);
	return {
		project: { ...compactProject(p), notes: p.notes },
		steps: steps.map((s) => ({ id: s.id, text: s.text, done: s.done, due: s.due })),
		log: log.slice(0, 15).map((l) => ({ id: l.id, text: l.text, at: new Date(l.created_at).toISOString() })),
		reminders: listReminders(p.id)
			.filter((r) => r.status === 'pending')
			.map((r) => ({ id: r.id, at: new Date(r.at).toISOString(), text: r.text, call: r.call }))
	};
});

export const PATCH = v1('projects', async ({ params, request }) => {
	const p = projectOr404(params.id!);
	const b = await readBody(request);
	const input: Record<string, unknown> = {};
	for (const k of ['status', 'next_step', 'title', 'area', 'due_date']) if (k in b) input[k] = b[k];
	try {
		return { ok: true, project: compactProject(updateProject(p.id, input)) };
	} catch (e) {
		throw new ApiError(400, e instanceof Error ? e.message : String(e));
	}
});
