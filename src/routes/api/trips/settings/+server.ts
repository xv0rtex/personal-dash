// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { json } from '@sveltejs/kit';
import { MODES, savePlaces, type Mode } from '#lib/server/trips.ts';
import { setSetting } from '#lib/server/db.ts';
import { invalidate } from '#lib/server/cache.ts';
import { body, str } from '#lib/server/http.ts';

const clamp = (v: unknown, min: number, max: number, def: number) => {
	const n = Math.round(Number(v));
	return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
};

export async function PUT({ request }) {
	const b = await body<Record<string, unknown>>(request);
	if (typeof b.calendarId === 'string') setSetting('trips.calendarId', str(b.calendarId, 300));
	if (Array.isArray(b.places)) {
		savePlaces(
			(b.places as { label: unknown; address: unknown }[])
				.map((p) => ({ label: str(p.label, 40), address: str(p.address, 200) }))
				.filter((p) => p.label && p.address)
				.slice(0, 30)
		);
	}
	if (b.margin !== undefined) setSetting('schedule.margin', String(clamp(b.margin, 0, 120, 10)));
	if (b.defaultMinutes !== undefined) setSetting('trips.defaultMinutes', String(clamp(b.defaultMinutes, 1, 300, 45)));
	if (typeof b.fromCalendar === 'boolean') setSetting('trips.fromCalendar', b.fromCalendar ? '1' : '0');
	if (typeof b.eventMode === 'string' && MODES.includes(b.eventMode as Mode)) setSetting('trips.eventMode', b.eventMode);
	if (typeof b.notify === 'boolean') setSetting('schedule.notify', b.notify ? '1' : '0');
	if (b.notifyBefore !== undefined) setSetting('schedule.notifyBefore', String(clamp(b.notifyBefore, 1, 120, 15)));
	invalidate('google:');
	invalidate('routes:');
	return json({ ok: true });
}
