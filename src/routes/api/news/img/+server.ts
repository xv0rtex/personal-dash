// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Fotos de las noticias, a través del dashboard (la web no carga imágenes de fuera). Solo las de tus
// feeds (URL firmada), sin poder entrar en tu red (netguard) y guardadas un par de días en disco.
import { error } from '@sveltejs/kit';
import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, DEMO_PORT } from '#lib/server/config.ts';
import { imgSig } from '#lib/server/integrations/news.ts';

const MAX = 4 * 1024 * 1024;
const KEEP_MS = 3 * 86400_000;
const dir = () => join(config.dataDir, 'news-img');

/** Qué es por los primeros bytes (no por lo que diga el servidor) */
function sniff(b: Buffer): string | null {
	if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
	if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
	if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
	if (b.subarray(0, 3).toString('latin1') === 'GIF') return 'image/gif';
	if (b.subarray(4, 12).toString('latin1').startsWith('ftypavi')) return 'image/avif';
	return null;
}

let lastSweep = 0;
function sweep() {
	if (Date.now() - lastSweep < 3_600_000) return;
	lastSweep = Date.now();
	try {
		for (const f of readdirSync(dir())) {
			const p = join(dir(), f);
			if (Date.now() - statSync(p).mtimeMs > KEEP_MS) unlinkSync(p);
		}
	} catch {
		/* nada que limpiar */
	}
}

const send = (buf: Buffer, type: string) =>
	new Response(new Uint8Array(buf), { headers: { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });

export async function GET({ url }) {
	const u = url.searchParams.get('u') ?? '';
	const s = url.searchParams.get('s') ?? '';
	const want = Buffer.from(imgSig(u));
	const got = Buffer.from(s);
	if (!/^https?:\/\//.test(u) || got.length !== want.length || !timingSafeEqual(got, want)) error(403, 'Firma no válida');

	mkdirSync(dir(), { recursive: true });
	const file = join(dir(), createHash('sha256').update(u).digest('hex'));
	if (existsSync(file)) {
		const buf = readFileSync(file);
		const type = sniff(buf);
		if (type) return send(buf, type);
	}
	sweep();
	// En desarrollo (y las fotos de la demo, que salen de su servidor local) se bajan tal cual;
	// en producción, nada de la red local
	const local = import.meta.env.DEV || (config.demo && u.startsWith(`http://127.0.0.1:${DEMO_PORT}/img/`));
	const fetcher = local ? (x: string, i: RequestInit) => fetch(x, i) : (await import('#lib/server/netguard.ts')).fetchPublic;
	let res;
	try {
		res = await fetcher(u, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; vida-dashboard)', accept: 'image/*' }, signal: AbortSignal.timeout(8000) } as never);
	} catch {
		error(502, 'No he podido bajar la foto');
	}
	if (!res.ok) error(502, 'La web de la foto no responde');
	const len = Number(res.headers.get('content-length') ?? 0);
	if (len > MAX) error(413, 'Foto demasiado grande');
	// Se corta al pasarse, aunque el servidor no diga cuánto pesa (si no, podría llenar la memoria)
	const parts: Uint8Array[] = [];
	let size = 0;
	try {
		for await (const c of (res.body ?? []) as AsyncIterable<Uint8Array>) {
			size += c.length;
			if (size > MAX) break;
			parts.push(c);
		}
	} catch {
		error(502, 'No he podido bajar la foto');
	}
	if (size > MAX) error(413, 'Foto demasiado grande');
	const buf = Buffer.concat(parts);
	const type = sniff(buf);
	if (!type) error(415, 'Eso no es una foto');
	try {
		writeFileSync(file, buf);
	} catch {
		/* sin caché: se sirve igual */
	}
	return send(buf, type);
}
