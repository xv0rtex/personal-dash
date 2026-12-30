// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo concreto del día, ya filtrado y ordenado, para que Claude escriba el resumen: qué tienes
// con hora y qué no se te puede pasar. Sin base de datos ni red: se prueba solo.
import { addDays, daysBetween, hhmmToMinutes, localParts, minutesToHHMM } from '../time.ts';

export type BriefRow = { time: string | null; title: string; sub: string; past: boolean };
export type BriefItem = { text: string; note: string };
export type Brief = { day: 'today' | 'tomorrow'; rows: BriefRow[]; watch: BriefItem[] };

export type BriefInput = {
	now: { date: string; hour: number; minute: number };
	/** Sin el calendario del trabajo. null = calendario sin conectar o caído */
	events: { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null }[] | null;
	trip: { date: string; legs: { id: string; to_label: string; leave: string; arrive_time: string; mode: string }[] } | null;
	todos: { summary: string; due: string | null }[];
	deadlines: { key: string; date: string; time: string | null; title: string; kind: string; project: string | null; project_id: number | null; behind: boolean }[];
	habits: { name: string; streak: number; weekly: number | null }[];
	/** Lo que está caído: servicios, máquinas y servidores */
	down: string[];
	importantMail: number;
};

/** Día y hora de Madrid, venga la fecha con zona horaria o sin ella */
function local(iso: string): { date: string; time: string | null } {
	if (iso.length <= 10) return { date: iso, time: null };
	if (!/(Z|[+-]\d{2}:?\d{2})$/.test(iso)) return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
	const p = localParts(new Date(iso));
	return { date: p.date, time: minutesToHHMM(p.hour * 60 + p.minute) };
}

const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : (xs[0] ?? ''));
const some = (xs: string[], n = 3) => (xs.length > n ? `${xs.slice(0, n).join(', ')} y ${xs.length - n} más` : list(xs));

function rowsOf(i: BriefInput, date: string): BriefRow[] {
	const legs = i.trip?.date === date ? i.trip.legs : [];
	const ids = new Set(legs.map((l) => l.id));
	const out: (Omit<BriefRow, 'past'> & { end: string | null; tick?: boolean })[] = [];
	const seen = new Set<string>();
	for (const e of i.events ?? []) {
		// Los traslados salen como «Sal hacia…», no otra vez como evento
		if (ids.has(e.id)) continue;
		const s = local(e.start);
		const f = local(e.end);
		// Lo de varios días (o que cruza la medianoche) también cuenta mientras dura
		const on = e.allDay ? s.date <= date && (f.date > date || s.date === date) : s.date === date || (s.date < date && (f.date > date || (f.date === date && f.time! > '00:00')));
		if (!on) continue;
		seen.add(`cal:${e.id}`);
		const time = e.allDay || s.date < date ? null : s.time;
		const until = e.allDay ? null : f.date > date ? '24:00' : f.time;
		out.push({ time, end: until, title: e.title, sub: [time && until && until !== '24:00' && until !== time ? `hasta las ${until}` : '', e.location?.split(',')[0] ?? ''].filter(Boolean).join(' · ') });
	}
	for (const l of legs) out.push({ time: l.leave, end: l.arrive_time, title: `Sal hacia ${l.to_label}`, sub: `${l.mode}, llegas a las ${l.arrive_time}` });
	for (const d of i.deadlines)
		if (d.date === date && d.time && !seen.has(d.key)) out.push({ time: d.time, end: null, title: d.title, sub: d.kind === 'exam' ? 'Examen' : 'Uni' });
	for (const t of i.todos) {
		const due = t.due ? local(t.due) : null;
		if (due?.date === date && due.time) out.push({ time: due.time, end: null, title: t.summary, sub: 'Recordatorio', tick: true });
	}
	out.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''));
	const today = date === i.now.date;
	const nowMin = i.now.hour * 60 + i.now.minute;
	return out
		// Un recordatorio sin hacer cuya hora ya pasó sale en lo pendiente, no como algo pasado
		.filter((r) => !(today && r.tick && hhmmToMinutes(r.time!) < nowMin))
		.map(({ end, tick: _, ...r }) => ({ ...r, past: today && (end ? hhmmToMinutes(end) <= nowMin : !!r.time && hhmmToMinutes(r.time) < nowMin) }));
}

function watchOf(i: BriefInput): BriefItem[] {
	const today = i.now.date;
	const nowTime = minutesToHHMM(i.now.hour * 60 + i.now.minute);
	const out: (BriefItem & { rank: number })[] = [];
	const onCalendar = new Set((i.events ?? []).filter((e) => !e.allDay).map((e) => `cal:${e.id}`));
	for (const d of i.deadlines) {
		const left = daysBetween(today, d.date);
		// Lo de hoy y mañana y, más allá, solo si al ritmo que llevas no llegas
		if (left > 1 && !d.behind) continue;
		// Con hora, hoy ya sale en su sitio
		if (left === 0 && (d.time || onCalendar.has(d.key))) continue;
		const verb = d.kind === 'exam' ? 'Examen' : d.kind === 'event' ? 'Uni' : 'Entrega';
		const when = left < 0 ? `se pasó hace ${-left} ${left === -1 ? 'día' : 'días'}` : left === 0 ? 'hoy' : left === 1 ? `mañana${d.time ? ` a las ${d.time}` : ''}` : `en ${left} días y vas tarde`;
		const note = d.kind === 'step' ? `${d.project}: ${left < 0 ? when : `vence ${when}`}` : `${verb} ${when}`;
		out.push({ rank: left < 0 ? 1 : left === 0 ? 0 : d.kind === 'exam' ? 1 : 4, text: d.title, note });
	}
	if (i.down.length) out.push({ rank: 2, text: some(i.down), note: i.down.length === 1 ? 'No responde' : 'No responden' });

	const late: string[] = [];
	for (const t of i.todos) {
		if (!t.due) continue;
		const due = local(t.due);
		if (due.date < today || (due.date === today && due.time && due.time < nowTime)) late.push(t.summary);
		else if (due.date === today && !due.time) out.push({ rank: 3, text: t.summary, note: 'Recordatorio para hoy' });
	}
	// Los atrasados van juntos: uno a uno taparían lo de hoy
	if (late.length) out.push({ rank: 5, text: some(late), note: late.length === 1 ? 'Recordatorio atrasado' : `${late.length} recordatorios atrasados` });
	if (i.importantMail) out.push({ rank: 6, text: i.importantMail === 1 ? 'Un correo importante' : `${i.importantMail} correos importantes`, note: 'Sin leer' });
	if (i.habits.length) {
		const top = [...i.habits].filter((h) => h.streak > 1).sort((a, b) => b.streak * (b.weekly ? 7 : 1) - a.streak * (a.weekly ? 7 : 1))[0];
		out.push({
			rank: 7,
			text: some(i.habits.map((h) => h.name)),
			note: `${i.habits.length === 1 ? 'Hábito' : 'Hábitos'} de hoy${top ? ` · ${i.habits.length > 1 ? `${top.name} lleva` : 'llevas'} ${top.streak} ${top.weekly ? 'semanas' : 'días'} de racha` : ''}`
		});
	}
	return out.sort((a, b) => a.rank - b.rank).map(({ rank: _, ...x }) => x);
}

export function buildBrief(i: BriefInput): Brief {
	const today = rowsOf(i, i.now.date);
	// Por la tarde, cuando ya no queda nada de hoy, lo que interesa es mañana
	if (i.now.hour >= 18 && !today.some((r) => !r.past && r.time)) {
		const rows = rowsOf(i, addDays(i.now.date, 1));
		if (rows.length) return { day: 'tomorrow', rows, watch: watchOf(i) };
	}
	return { day: 'today', rows: today, watch: watchOf(i) };
}

export function briefText(b: Brief): string {
	const rows = b.rows.filter((r) => !r.past);
	return [
		rows.length ? [b.day === 'today' ? 'Hoy:' : 'Mañana:', ...rows.map((r) => `${r.time ?? 'Todo el día'} · ${r.title}${r.sub ? ` (${r.sub})` : ''}`)].join('\n') : '',
		b.watch.length ? ['Pendiente:', ...b.watch.map((w) => `· ${w.text} (${w.note.charAt(0).toLowerCase()}${w.note.slice(1)})`)].join('\n') : ''
	]
		.filter(Boolean)
		.join('\n\n');
}
