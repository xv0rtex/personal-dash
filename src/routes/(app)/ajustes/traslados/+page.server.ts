// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { canNotify } from '#lib/server/notify.ts';
import { integrations } from '#lib/server/config.ts';
import { getSetting } from '#lib/server/db.ts';
import { isConnected, writableCalendars } from '#lib/server/integrations/google.ts';
import { defaultMinutes, eventMode, fromCalendarEnabled, getPlaces, legacyCount, listTrips, sourceCalendar, tripsCalendarId, tripsEnabled } from '#lib/server/trips.ts';
import { calendarMeta } from '#lib/server/integrations/google.ts';
import { addDays, localParts } from '#lib/time.ts';
import { errMsg } from '#lib/server/http.ts';

export async function load() {
	const google = integrations.google() && isConnected();
	const today = localParts().date;
	let calendars: { id: string; name: string; primary: boolean }[] = [];
	let trips: Awaited<ReturnType<typeof listTrips>> = [];
	let problem = '';
	let sourceName = '';
	try {
		if (google) calendars = await writableCalendars();
		if (google && sourceCalendar()) sourceName = (await calendarMeta()).get(sourceCalendar()!)?.name ?? '';
		if (tripsEnabled()) trips = await listTrips(today, addDays(today, 20));
	} catch (e) {
		problem = errMsg(e);
	}
	return {
		google,
		calendars,
		calendarId: tripsCalendarId(),
		trips,
		problem,
		places: getPlaces(),
		margin: Number(getSetting('schedule.margin', '10')),
		defaultMinutes: defaultMinutes(),
		notify: getSetting('schedule.notify', '1') === '1',
		notifyBefore: Number(getSetting('schedule.notifyBefore', '15')),
		legacy: legacyCount(),
		maps: integrations.maps(),
		fromCalendar: fromCalendarEnabled(),
		eventMode: eventMode(),
		sourceName,
		ha: canNotify()
	};
}
