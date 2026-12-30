// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Subir un archivo desde la web a una idea del taller: queda en su carpeta recibidos/
import { error, json } from '@sveltejs/kit';
import { errMsg } from '#lib/server/http.ts';
import { getIdea, uploadIdeaFile } from '#lib/server/taller.ts';

const MAX = 20 * 1024 * 1024;

export async function POST({ params, request, url }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getIdea(id)) error(404, 'Esa idea no existe');
	const name = (url.searchParams.get('name') ?? '').trim();
	if (!name) error(400, 'Falta el nombre del archivo');
	if (Number(request.headers.get('content-length') ?? 0) > MAX) error(413, 'Demasiado grande (máximo 20 MB por archivo)');
	const data = new Uint8Array(await request.arrayBuffer());
	if (!data.length) error(400, 'El archivo está vacío');
	if (data.length > MAX) error(413, 'Demasiado grande (máximo 20 MB por archivo)');
	try {
		return json({ ok: true, path: await uploadIdeaFile(id, name, data), idea: getIdea(id) });
	} catch (e) {
		error(502, errMsg(e));
	}
}
