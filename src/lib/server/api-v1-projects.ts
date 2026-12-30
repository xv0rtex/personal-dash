// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Forma compacta de un proyecto para las apps (/api/v1).
import type { Project } from './projects';

export const compactProject = (p: Project) => ({
	id: p.id,
	title: p.title,
	status: p.status,
	area: p.area,
	next_step: p.next_step,
	steps_done: p.steps_done,
	steps_total: p.steps_total,
	progress: p.steps_total ? Math.round((p.steps_done / p.steps_total) * 100) / 100 : null,
	due_date: p.due_date,
	next_due: p.next_due,
	reminders_pending: p.reminders_pending,
	tags: p.tags,
	link: p.link,
	updated_at: p.updated_at,
	last_log_at: p.last_log_at
});
