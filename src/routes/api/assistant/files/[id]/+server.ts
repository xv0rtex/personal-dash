// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { chatFile, chatFilePath } from '#lib/server/chatfiles.ts';

// Lo que se puede ver en el navegador sin riesgo (sin HTML ni SVG, que podrían llevar scripts)
const INLINE = /^(image\/(png|jpeg|gif|webp)|application\/pdf|audio\/mpeg|video\/mp4|text\/plain)/;

/** Un archivo del chat limpio. ?ver lo abre en el navegador (si es seguro); si no, se descarga */
export function GET({ params, url }) {
	const meta = chatFile(params.id);
	const path = chatFilePath(params.id);
	if (!meta || !path) error(404, 'Ese archivo ya no está (se borran a los 14 días)');
	const inline = url.searchParams.has('ver') && INLINE.test(meta.type);
	const ascii = meta.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
	return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
		headers: {
			'content-type': inline ? meta.type : 'application/octet-stream',
			'content-length': String(meta.size),
			'content-disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'",
			'cache-control': 'private, max-age=86400'
		}
	});
}
