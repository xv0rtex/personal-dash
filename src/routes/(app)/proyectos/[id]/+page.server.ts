// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { getProject, listItems, listReminders } from '#lib/server/projects.ts';
import { callsEnabled } from '#lib/server/calls.ts';
import { availableChannels, canNotify } from '#lib/server/notify.ts';
import { ideaByProject, ideaSteps, refreshFiles } from '#lib/server/taller.ts';
import { printerEnabled } from '#lib/server/printer.ts';

export async function load({ params }) {
	const id = Number(params.id);
	const project = Number.isInteger(id) ? getProject(id) : null;
	if (!project) error(404, 'Ese proyecto ya no existe');
	// Si es una idea del taller: su estado y sus archivos (al día si el taller responde)
	let idea = ideaByProject(id);
	if (idea && idea.status !== 'working' && idea.status !== 'queued') {
		await refreshFiles(idea.id).catch(() => {});
		idea = ideaByProject(id);
	}
	return {
		project,
		...listItems(id),
		reminders: listReminders(id),
		canCall: callsEnabled(),
		canNotify: canNotify(),
		idea,
		ideaSteps: idea ? ideaSteps(idea.id) : [],
		canTelegram: availableChannels().includes('telegram'),
		canPrint: await printerEnabled()
	};
}
