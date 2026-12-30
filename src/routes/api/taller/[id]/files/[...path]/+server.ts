// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Un archivo de una idea, para verlo en el navegador (una web generada se abre con sus estilos e
// imágenes porque las rutas relativas caen aquí también) o descargarlo con ?descargar.
// Va en un sandbox: lo que haya generado Claude no corre con tu sesión del dashboard.
import { error } from '@sveltejs/kit';
import { getIdea, ideaFile } from '#lib/server/taller.ts';

export async function GET({ params, url }) {
	const id = Number(params.id);
	if (!Number.isInteger(id) || !getIdea(id)) error(404, 'Esa idea no existe');
	const path = params.path ?? '';
	const res = await ideaFile(id, path).catch((e) => error(502, e instanceof Error ? e.message : String(e)));
	if (!res.ok) error(res.status === 404 ? 404 : 502, res.status === 404 ? 'Ese archivo no existe' : 'El taller no responde');
	const name = path.split('/').pop() || 'archivo';
	const headers: Record<string, string> = {
		'content-type': res.headers.get('content-type') ?? 'application/octet-stream',
		'content-security-policy': 'sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads',
		'x-content-type-options': 'nosniff',
		'cache-control': 'no-store',
		'referrer-policy': 'no-referrer'
	};
	const len = res.headers.get('content-length');
	if (len) headers['content-length'] = len;
	if (url.searchParams.has('descargar')) headers['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
	return new Response(res.body, { headers });
}
