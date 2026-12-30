// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { integrations } from '#lib/server/config.ts';
import { canNotify } from '#lib/server/notify.ts';
import { errMsg } from '#lib/server/http.ts';
import { allCalendars, isConnected } from '#lib/server/integrations/google.ts';
import { projectCalendarStatus } from '#lib/server/projectcal.ts';
import { deadlineSettings, uniCalendarDeadlines, type Deadline } from '#lib/server/uni.ts';
import { addDays, localParts } from '#lib/time.ts';

export async function load() {
	const google = integrations.google() && isConnected();
	const settings = deadlineSettings();
	let calendars: Awaited<ReturnType<typeof allCalendars>> = [];
	let preview: Deadline[] = [];
	let problem = '';
	try {
		if (google) calendars = await allCalendars();
		if (google && settings.calendarId) {
			const today = localParts().date;
			preview = (await uniCalendarDeadlines(today, addDays(today, 60))).slice(0, 8);
		}
	} catch (e) {
		problem = errMsg(e);
	}
	return { google, calendars, settings, preview, problem, canNotify: canNotify(), projectCal: projectCalendarStatus() };
}
