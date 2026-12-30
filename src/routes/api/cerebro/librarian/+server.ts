// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cerebro: el bibliotecario. GET cómo va (y la última pasada), POST «Repasar ahora», PUT ajustes, DELETE parar
import { error, json } from '@sveltejs/kit';
import { body } from '#lib/server/http.ts';
import { setSetting } from '#lib/server/db.ts';
import { cerebroActive, lastLibrarian, librarianSettings, librarianStatus, startLibrarian } from '#lib/server/cerebro.ts';

const guard = () => {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible');
};

export async function GET() {
	guard();
	const st = await librarianStatus().catch((e) => ({ status: 'error' as const, error: e instanceof Error ? e.message : String(e) }));
	// La pasada que acaba de terminar (aunque el planificador aún no la haya guardado)
	const saved = lastLibrarian();
	const done = 'result' in st && st.status === 'done' && st.result ? { ...st.result, at: st.ended ?? Date.now() } : null;
	const last = done && (!saved || done.at > saved.at) ? done : saved;
	return json({ ...st, last, settings: librarianSettings() });
}

export async function POST({ request }) {
	guard();
	const b = await body<{ full?: boolean }>(request);
	try {
		const started = await startLibrarian('manual', !!b.full);
		if (!started) error(409, 'El bibliotecario ya está trabajando');
		return json({ ok: true });
	} catch (e) {
		if ((e as { status?: number }).status) throw e;
		error(502, e instanceof Error ? e.message : String(e));
	}
}

export async function PUT({ request }) {
	guard();
	const b = await body<{ enabled?: boolean; time?: string; model?: string }>(request);
	if (typeof b.enabled === 'boolean') setSetting('cerebro.librarian', b.enabled ? '1' : '0');
	if (typeof b.time === 'string' && /^\d{2}:\d{2}$/.test(b.time)) setSetting('cerebro.librarianTime', b.time);
	if (typeof b.model === 'string' && ['sonnet', 'opus', 'haiku'].includes(b.model)) setSetting('cerebro.librarianModel', b.model);
	return json(librarianSettings());
}

export async function DELETE() {
	guard();
	const { tallerJson } = await import('#lib/server/taller.ts');
	await tallerJson('/cerebro/bibliotecario', { method: 'DELETE' }).catch(() => {});
	return json({ ok: true });
}
