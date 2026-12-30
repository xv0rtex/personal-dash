// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { getProject, listItems, listReminders } from '#lib/server/projects.ts';

export function GET({ params }) {
	const id = Number(params.id);
	const project = Number.isInteger(id) ? getProject(id) : null;
	if (!project) error(404, 'Ese proyecto ya no existe');
	return json({ project, ...listItems(id), reminders: listReminders(id) });
}
