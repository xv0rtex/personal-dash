// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Fotos que se guardan en la base de datos (experiencias y diario). El navegador ya las manda
// reducidas y en JPEG (src/lib/photo.ts); aquí solo se comprueba que lo son de verdad.
import { error } from '@sveltejs/kit';

const MAX = 6 * 1024 * 1024;

export async function readJpeg(request: Request): Promise<Buffer> {
	if (Number(request.headers.get('content-length') ?? 0) > MAX) error(413, 'La foto pesa demasiado (máximo 6 MB)');
	const buf = Buffer.from(await request.arrayBuffer());
	if (buf.length > MAX) error(413, 'La foto pesa demasiado (máximo 6 MB)');
	if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) error(415, 'Eso no parece una foto');
	return buf;
}
