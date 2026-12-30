// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '#lib/server/config.ts';

const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif' };

export function GET({ params }) {
	const m = params.name.match(/^[a-f0-9]{24}\.(jpg|png|webp|gif|avif)$/);
	if (!m) error(404);
	try {
		const buf = readFileSync(join(config.dataDir, 'gift-images', params.name));
		return new Response(new Uint8Array(buf), { headers: { 'content-type': TYPES[m[1]], 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
	} catch {
		error(404);
	}
}
