// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El taller avisa aquí cuando termina (o falla) un paso. Va con TALLER_SECRET, no con sesión.
import { error, json } from '@sveltejs/kit';
import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from '#lib/server/config.ts';
import { onStepDone, tallerEnabled, type StepResult } from '#lib/server/taller.ts';

const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

export async function POST({ request }) {
	const h = request.headers.get('authorization') ?? '';
	if (!tallerEnabled() || !h.startsWith('Bearer ') || !same(h.slice(7), config.tallerSecret)) error(401, 'No autorizado');
	let b: StepResult;
	try {
		b = (await request.json()) as StepResult;
	} catch {
		error(400, 'JSON no válido');
	}
	if (!Number.isInteger(Number(b.idea_id)) || !Number.isInteger(Number(b.step_id))) error(400, 'Faltan datos');
	await onStepDone(b);
	return json({ ok: true });
}
