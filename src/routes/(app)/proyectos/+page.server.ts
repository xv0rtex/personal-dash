// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { listProjects } from '#lib/server/projects.ts';
import { deadlineSettings, upcomingDeadlines } from '#lib/server/uni.ts';

export async function load() {
	return {
		projects: listProjects(),
		// Lo que vence de la uni (calendario y proyectos): para la vista Uni
		deadlines: await upcomingDeadlines({ area: 'uni', days: 60 }).catch(() => []),
		uniCalendar: !!deadlineSettings().calendarId
	};
}
