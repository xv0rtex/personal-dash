// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// GET /api/v1/summary → todo lo que pinta el notch en una sola petición (según los permisos).
import { openReminders, v1 } from '#lib/server/api-v1.ts';
import { listProjects } from '#lib/server/projects.ts';
import { upcomingDeadlines } from '#lib/server/uni.ts';
import { compactProject } from '#lib/server/api-v1-projects.ts';

export const GET = v1(null, async ({ locals }) => {
	const scopes = locals.apiToken!.scopes;
	const out: Record<string, unknown> = { now: new Date().toISOString() };
	if (scopes.includes('reminders')) {
		try {
			const { items } = openReminders();
			out.reminders = {
				overdue: items.filter((i) => i.overdue),
				today: items.filter((i) => i.today && !i.overdue),
				upcoming: items.filter((i) => !i.overdue && !i.today && i.due).slice(0, 10),
				undated_count: items.filter((i) => !i.due).length
			};
		} catch (e) {
			out.reminders = { error: e instanceof Error ? e.message : String(e) };
		}
	}
	if (scopes.includes('projects')) {
		const all = listProjects();
		out.projects = {
			in_progress: all.filter((p) => p.status === 'progress').map(compactProject),
			waiting: all.filter((p) => p.status === 'waiting').map(compactProject),
			ideas_count: all.filter((p) => p.status === 'idea').length,
			deadlines: (await upcomingDeadlines({ days: 14 }).catch(() => [])).slice(0, 10)
		};
	}
	return out;
});
