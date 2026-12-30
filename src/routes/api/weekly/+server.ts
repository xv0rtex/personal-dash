// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg } from '#lib/server/http.ts';
import { generateReview, latestReview, saveWeeklySettings, weeklySettings } from '#lib/server/weekly.ts';

export const GET = () => json({ review: latestReview(), settings: weeklySettings() });

// Generarlo ahora (o rehacer el de esta semana)
export async function POST() {
	try {
		return json(await generateReview());
	} catch (e) {
		error(500, errMsg(e));
	}
}

export async function PUT({ request }) {
	const b = await body<{ enabled?: boolean; time?: string }>(request);
	saveWeeklySettings(b);
	return json(weeklySettings());
}
