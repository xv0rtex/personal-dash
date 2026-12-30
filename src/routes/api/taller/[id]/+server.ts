// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Una idea del taller: siguiente paso (POST), parar (DELETE) o ver cómo va (GET).
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { cancelIdea, continueIdea, getIdea, ideaProgress, ideaSteps, refreshFiles } from '#lib/server/taller.ts';

function idea(params: { id: string }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getIdea(id)) error(404, 'Esa idea no existe');
	return id;
}

export async function GET({ params }) {
	const id = idea(params);
	const working = getIdea(id)?.status === 'working';
	// Trabajando: lo que va haciendo en vivo (la lista de archivos se refresca al acabar)
	const [live] = await Promise.all([working ? ideaProgress(id) : null, working ? null : refreshFiles(id).catch(() => {})]);
	return json({ idea: getIdea(id), steps: ideaSteps(id), live });
}

export async function POST({ params, request }) {
	const id = idea(params);
	const b = await body(request);
	try {
		const r = await continueIdea(id, { instructions: b.instructions, model: b.model, notify: b.notify });
		return json(r);
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ params }) {
	const id = idea(params);
	try {
		return json({ message: await cancelIdea(id) });
	} catch (e) {
		error(400, errMsg(e));
	}
}
