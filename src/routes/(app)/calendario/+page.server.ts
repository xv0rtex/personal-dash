// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { features } from '#lib/server/features.ts';
import { loadAgenda } from '#lib/server/dashboard.ts';
import { config } from '#lib/server/config.ts';
import { lastPlan } from '#lib/server/week-plan.ts';
import { addDays, localParts, weekdayOf } from '#lib/time.ts';

export type CalView = 'semana' | 'horario' | 'mes' | 'agenda';
const AGENDA_DAYS = 30;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function lastOfMonth(iso: string) {
	const [y, m] = iso.split('-').map(Number);
	return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

// ?v=semana (por defecto) | mes | agenda, y ?d=aaaa-mm-dd para el día de referencia
// (?w= es el de antes, de cuando solo había semana)
export async function load({ url }) {
	const today = localParts().date;
	const v = url.searchParams.get('v');
	const on = features();
	const view: CalView = v === 'mes' || v === 'agenda' || (v === 'horario' && on.horario) ? v : 'semana';
	const d = url.searchParams.get('d') ?? url.searchParams.get('w');
	const base = d && ISO.test(d) ? d : today;

	let from: string, to: string;
	if (view === 'mes') {
		const first = base.slice(0, 8) + '01';
		const last = lastOfMonth(base);
		from = addDays(first, -weekdayOf(first));
		to = addDays(last, 6 - weekdayOf(last));
	} else if (view === 'agenda') {
		from = base;
		to = addDays(base, AGENDA_DAYS - 1);
	} else {
		from = addDays(base, -weekdayOf(base));
		to = addDays(from, 6);
	}
	return { view, base, from, to, monday: from, agenda: await loadAgenda(from, to),
		// Lo último acordado con TARS, para deshacerlo de una vez
		plan: lastPlan(),
		// El calendario del trabajo (función «Trabajo»): se sube por .ics y, si hay vista Horario, solo se ve ahí
		push: on.trabajo && !!config.pushCalendarId,
		workCal: on.trabajo && on.horario ? config.pushCalendarId || null : null
	};
}
