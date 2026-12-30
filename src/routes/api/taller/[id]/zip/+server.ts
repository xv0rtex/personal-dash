// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Todo lo de una idea en un .zip (sin node_modules ni .git).
import { error } from '@sveltejs/kit';
import { getIdea, ideaZip } from '#lib/server/taller.ts';

export async function GET({ params }) {
	const id = Number(params.id);
	const idea = Number.isInteger(id) ? getIdea(id) : null;
	if (!idea) error(404, 'Esa idea no existe');
	const res = await ideaZip(id).catch((e) => error(502, e instanceof Error ? e.message : String(e)));
	if (!res.ok) error(res.status === 404 ? 404 : 502, res.status === 404 ? 'Aún no hay archivos' : 'El taller no responde');
	const name = `${idea.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'idea'}.zip`;
	return new Response(res.body, {
		headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, 'cache-control': 'no-store' }
	});
}
