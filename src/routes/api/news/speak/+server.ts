// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El resumen de noticias leído con la voz de TARS (la del servidor de voz: ElevenLabs, o OpenAI si
// falla). El MP3 se guarda unos días por si lo vuelves a escuchar, así no se paga dos veces.
import { error } from '@sveltejs/kit';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, integrations } from '#lib/server/config.ts';
import { cachedBrief, type BriefCategory } from '#lib/server/news-brief.ts';
import { recordUsage } from '#lib/server/usage.ts';
import { newsScript } from '#lib/news-script.ts';
import { voiceAuth } from '#lib/server/voice-sign.ts';

const CATS: BriefCategory[] = ['actualidad', 'ciber', 'all'];
const KEEP_MS = 3 * 86400_000;
const dir = () => join(config.dataDir, 'tts');

function prune() {
	try {
		for (const f of readdirSync(dir())) {
			const p = join(dir(), f);
			if (Date.now() - statSync(p).mtimeMs > KEEP_MS) unlinkSync(p);
		}
	} catch {
		/* nada */
	}
}

const mp3 = (buf: Buffer) => new Response(new Uint8Array(buf), { headers: { 'content-type': 'audio/mpeg', 'content-length': String(buf.length), 'cache-control': 'private, max-age=86400' } });

export async function GET({ url }) {
	if (!integrations.call()) error(404, 'No hay servidor de voz');
	const cat = (CATS.includes(url.searchParams.get('cat') as BriefCategory) ? url.searchParams.get('cat') : 'actualidad') as BriefCategory;
	const brief = cachedBrief(cat);
	if (!brief) error(404, 'Ese resumen ya no está: rehazlo');
	const text = newsScript(cat, brief).join('\n\n');
	const key = createHash('sha1').update(text).digest('hex').slice(0, 20);
	const file = join(dir(), `${key}.mp3`);
	if (existsSync(file)) return mp3(readFileSync(file));

	const auth = voiceAuth('speak');
	let res: Response;
	try {
		res = await fetch(`${config.voiceUrl}/speak`, {
			method: 'POST',
			headers: { authorization: auth, 'content-type': 'application/json' },
			body: JSON.stringify({ text }),
			signal: AbortSignal.timeout(100_000)
		});
	} catch {
		error(502, 'El servidor de voz no responde');
	}
	if (!res.ok) {
		const msg = await res
			.json()
			.then((j: { error?: string }) => j.error)
			.catch(() => null);
		error(res.status === 404 ? 501 : 502, msg || `El servidor de voz ha fallado (${res.status})`);
	}
	const buf = Buffer.from(await res.arrayBuffer());
	try {
		mkdirSync(dir(), { recursive: true });
		writeFileSync(file, buf);
		prune();
	} catch {
		/* sin caché: se sirve igual */
	}
	// Lo gastado, en Consumo (Resumen de noticias)
	recordUsage('noticias', [{ service: 'tts', model: res.headers.get('x-tts-model') || 'tts', units: Number(res.headers.get('x-tts-chars')) || text.length }], `noticias-voz:${key}`);
	return mp3(buf);
}
