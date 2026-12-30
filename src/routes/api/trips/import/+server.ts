// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { importLegacySchedule } from '#lib/server/trips.ts';
import { errMsg } from '#lib/server/http.ts';

export async function POST() {
	try {
		return json({ created: await importLegacySchedule() });
	} catch (e) {
		error(500, errMsg(e));
	}
}
