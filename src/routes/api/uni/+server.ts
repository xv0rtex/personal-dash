// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Ajustes de la uni: qué calendario es el de la universidad y a qué hora avisar de las entregas.
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { invalidate } from '#lib/server/cache.ts';
import { deadlineSettings, saveDeadlineSettings, upcomingDeadlines } from '#lib/server/uni.ts';

export async function GET({ url }) {
	const area = url.searchParams.get('area');
	return json(await upcomingDeadlines({ area: area === 'uni' || area === 'personal' || area === 'trabajo' ? area : undefined }));
}

export async function PUT({ request }) {
	const b = await body(request);
	try {
		saveDeadlineSettings({
			calendarId: typeof b.calendarId === 'string' ? b.calendarId : undefined,
			dayBefore: typeof b.dayBefore === 'string' ? b.dayBefore : undefined,
			sameDay: typeof b.sameDay === 'string' ? b.sameDay : undefined
		});
		invalidate('google:events');
		return json(deadlineSettings());
	} catch (e) {
		error(400, errMsg(e));
	}
}
