// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { plainJob, stopPlainJob } from '#lib/server/plainchat.ts';

/** Cómo va una respuesta del chat limpio (con lo que va haciendo) */
export function GET({ params }) {
	const job = plainJob(params.id);
	if (!job) error(404, 'Esa respuesta se ha perdido (¿se ha reiniciado el servidor?). Vuelve a preguntar.');
	const seconds = Math.round(((job.ended ?? Date.now()) - job.started) / 1000);
	if (job.status === 'running') return json({ status: 'running', seconds, progress: job.progress ?? null, stoppable: !!job.cancel });
	if (job.status === 'error') return json({ status: 'error', error: job.error, progress: job.progress ?? null });
	return json({ status: 'done', seconds, ...job.result });
}

/** Pararla: te llega lo que llevaba */
export function DELETE({ params }) {
	if (!stopPlainJob(params.id)) error(409, 'Ya no se puede parar');
	return json({ ok: true });
}
