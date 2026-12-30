// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { createProject, deleteProject, getProject, listProjects, updateProject, type ProjectInput } from '#lib/server/projects.ts';
import { body, errMsg } from '#lib/server/http.ts';

const pick = (b: Record<string, unknown>): ProjectInput => {
	const out: Record<string, unknown> = {};
	for (const k of ['title', 'notes', 'next_step', 'status', 'size', 'tags', 'link', 'area', 'due_date', 'source_ref', 'mode']) if (k in b) out[k] = b[k];
	return out as ProjectInput;
};

export function GET() {
	return json(listProjects());
}

export async function POST({ request }) {
	const b = await body(request);
	try {
		return json(createProject(pick(b)));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function PATCH({ request }) {
	const b = await body(request);
	const id = Number(b.id);
	if (!Number.isInteger(id) || !getProject(id)) error(404, 'Ese proyecto ya no existe');
	try {
		return json(updateProject(id, pick(b)));
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	const id = Number(b.id);
	if (!Number.isInteger(id)) error(400, 'Falta el id');
	deleteProject(id);
	return json({ ok: true });
}
