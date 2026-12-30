// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Regalos: una foto pegada o subida (cuando la tienda no da la suya). Se guarda en DATA_DIR/gift-images.
import { error, json } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '#lib/server/config.ts';
import { feature } from '#lib/server/features.ts';

const MAX = 8 * 1024 * 1024;

/** El tipo de verdad, por los primeros bytes (no por lo que diga el navegador) */
function sniff(b: Buffer): string | null {
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
	if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
	if (b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
	if (b.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
	if (b.subarray(4, 12).toString('ascii').startsWith('ftypavif')) return 'avif';
	return null;
}

export async function POST({ request }) {
	if (!feature('regalos')) error(404);
	const len = Number(request.headers.get('content-length') ?? 0);
	if (len > MAX) error(413, 'La foto pesa demasiado (máximo 8 MB)');
	const buf = Buffer.from(await request.arrayBuffer());
	if (buf.length > MAX) error(413, 'La foto pesa demasiado (máximo 8 MB)');
	const ext = sniff(buf);
	if (!ext) error(415, 'Eso no parece una foto (JPG, PNG, WebP, GIF o AVIF)');
	const dir = join(config.dataDir, 'gift-images');
	mkdirSync(dir, { recursive: true });
	const name = `${randomBytes(12).toString('hex')}.${ext}`;
	writeFileSync(join(dir, name), buf);
	return json({ url: `/api/gifts/image/${name}` });
}
