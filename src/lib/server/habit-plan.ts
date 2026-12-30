// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Las sesiones de un hábito con meta semanal (el gym): TARS busca huecos en tu calendario, te propone
// la semana y, cuando la aceptas, la reserva. Si llega la hora y no lo has hecho, pasa ese mismo
// evento a otro hueco de la semana. Todo con reglas: no gasta IA. Las cuentas, en habit-rules.ts.
import { db, getSetting, setSetting } from './db';
import { integrations } from './config';
import { getHabit, habitViews, setLog, type Habit, type HabitView } from './habits';
import { earlySpan, mondayOf, MORNINGS, pickSlots, slotKey, type DayBusy, type Mornings, type Slot } from './habit-rules';
import { once } from './notify';
import { runMinutesOn } from './run';
import { restWeeks } from './run-store';
import { create, deliver, getNudge, settleNudge, type Nudge } from './tars';
import * as google from './integrations/google';
import type { Span } from './tars-rules';
import { addDays, hhmmToMinutes, localParts, localToDate, minutesToHHMM, shortDate, weekdayOf, DAY_NAMES } from '#lib/time.ts';

export type SlotRow = Slot & { id: number; habit_id: number; calendar_id: string; event_id: string; status: 'booked' | 'done' | 'missed' | 'dropped'; moved_from: number | null };

/** Lo que se espera después de la sesión antes de darla por fallada (ducharte, volver y marcarlo) */
const GRACE = 60 * 60_000;
const startsAt = (s: Slot) => localToDate(s.date, s.start).getTime();
const endsAt = (s: Slot) => localToDate(s.date, s.end).getTime();
const setStatus = (id: number, status: SlotRow['status']) => db.prepare('UPDATE habit_slots SET status = ? WHERE id = ?').run(status, id);

/** Días sin hora de entrada: ni de madrugada ni solo por la tarde */
const OFF_FROM = 10 * 60;
/** Hasta esta hora, una sesión es de las de madrugar */
const EARLY_MAX = 9 * 60 + 30;

export function mornings(): Mornings {
	try {
		return { ...MORNINGS, ...(JSON.parse(getSetting('habits.mornings', '{}')) as Partial<Mornings>) };
	} catch {
		return MORNINGS;
	}
}

export function saveMornings(b: Record<string, unknown>) {
	const hm = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
	const work = Array.isArray(b.work) && b.work.length === 7 ? b.work.map((v) => v || '') : null;
	if (!work || !work.every((v) => v === '' || hm(v))) throw new Error('Revisa las horas de entrada');
	if (!hm(b.from)) throw new Error('Pon desde qué hora se puede');
	const before = Math.round(Number(b.before));
	const prep = Math.round(Number(b.prep));
	if (!(before >= 0 && before <= 180)) throw new Error('Entre acabar y trabajar, de 0 a 180 minutos');
	if (!(prep >= 0 && prep <= 120)) throw new Error('Para levantarte antes, de 0 a 120 minutos');
	setSetting('habits.mornings', JSON.stringify({ work, before, from: b.from, prep, remind: b.remind !== false } satisfies Mornings));
}

export const calendarReady = () => integrations.google() && google.isConnected();

/** «lunes de 18:00 a 19:00» (hoy y mañana, por su nombre) */
export function sayDay(date: string): string {
	const today = localParts().date;
	return date === today ? 'hoy' : date === addDays(today, 1) ? 'mañana' : `el ${DAY_NAMES[weekdayOf(date)].toLowerCase()}`;
}
const line = (s: Slot) => `${DAY_NAMES[weekdayOf(s.date)]} ${Number(s.date.slice(8))}, de ${s.start} a ${s.end}`;

export const slotsOf = (habitId: number, monday: string) =>
	db.prepare("SELECT * FROM habit_slots WHERE habit_id = ? AND date >= ? AND date <= ? AND status IN ('booked', 'done') ORDER BY date, start").all(habitId, monday, addDays(monday, 6)) as SlotRow[];

// ---- Buscar huecos --------------------------------------------------------------------------

/** Lo ocupado cada día: tus calendarios de la agenda y los traslados. `skip`: el evento que se va a mover. */
export type NamedDay = DayBusy & { busy: (Span & { title: string })[]; /** Primera salida de casa */ leave?: number };
export async function busyDays(from: string, to: string, skip?: string): Promise<NamedDay[]> {
	const events = (await google.listEvents(from, to)).filter((e) => !e.allDay && e.id !== skip);
	const { listTrips, tripsEnabled } = await import('./trips');
	const trips = tripsEnabled() ? await listTrips(from, to).catch(() => []) : [];
	const now = localParts();
	const min = (iso: string) => {
		const p = localParts(new Date(iso));
		return { date: p.date, min: p.hour * 60 + p.minute };
	};
	const out: NamedDay[] = [];
	for (let d = from; d <= to; d = addDays(d, 1)) {
		const busy: NamedDay['busy'] = [];
		for (const e of events) {
			const a = min(e.start);
			const b = min(e.end);
			if (a.date > d || b.date < d) continue;
			busy.push({ start: a.date < d ? 0 : a.min, end: b.date > d ? 24 * 60 : b.min, title: e.title });
		}
		const leaves = trips.filter((t) => t.date === d).map((t) => hhmmToMinutes(t.leave));
		for (const t of trips) if (t.date === d) busy.push({ start: hhmmToMinutes(t.leave), end: Math.max(hhmmToMinutes(t.arrive_time), t.end_time ? hhmmToMinutes(t.end_time) : 0), title: `Traslado: ${t.title}` });
		out.push({ date: d, busy, ...(leaves.length ? { leave: Math.min(...leaves) } : {}), ...(d === now.date ? { from: now.hour * 60 + now.minute + 30 } : {}) });
	}
	return out;
}

/** Hasta `n` huecos para el hábito en lo que queda de esa semana */
async function find(h: HabitView, monday: string, n: number, opts: { avoid?: string[]; skip?: string; /** Lo sugerido a otros hábitos en la misma tanda */ also?: Suggested[] } = {}): Promise<Slot[]> {
	const today = localParts().date;
	const from = monday > today ? monday : today;
	const to = addDays(monday, 6);
	if (n <= 0 || from > to) return [];
	const done = h.history.filter((c) => c.done && c.date >= monday && c.date <= to).map((c) => c.date);
	const taken = [...new Set([...done, ...slotsOf(h.id, monday).filter((s) => s.event_id !== opts.skip).map((s) => s.date)])];
	const others = [...othersIn(h, from, to), ...(opts.also ?? []).filter((s) => s.date >= from && s.date <= to)];
	const m = mornings();
	const days = (await busyDays(from, to, opts.skip))
		.filter((d) => h.days[weekdayOf(d.date)] !== '0')
		.map((d): DayBusy => {
			const day: DayBusy = { ...d, minutes: runMinutesOn(h.id, d.date), tier: others.some((o) => o.sport && o.date === d.date) ? 2 : h.days[weekdayOf(d.date)] === '2' ? 1 : 0 };
			for (const o of others) if (o.start && o.date === d.date) day.busy = [...day.busy, { start: hhmmToMinutes(o.start), end: hhmmToMinutes(o.end) }];
			if (!h.early) return day;
			const early = earlySpan(m, weekdayOf(d.date), d.leave);
			return early ? { ...day, early } : { ...day, opens: Math.min(OFF_FROM, hhmmToMinutes(h.slot_from)) };
		});
	return pickSlots(days, { from: h.slot_from, to: h.slot_to, minutes: h.session_min }, n, taken, new Set(opts.avoid));
}

/** El gym y correr, mejor en días distintos. Leer, por ejemplo, puede ir con cualquiera. */
const sport = (h: Habit) => h.source === 'opengym' || !!h.early;

/** Lo de los otros hábitos esos días: lo reservado, lo hecho y lo propuesto que aún no has contestado */
function othersIn(h: HabitView, from: string, to: string): { date: string; start: string; end: string; sport: boolean }[] {
	return habitViews()
		.filter((o) => o.id !== h.id && o.weekly)
		.flatMap((o) => {
			const both = sport(h) && sport(o);
			const open = openPlans(o.id).at(-1);
			const slots = [
				...(db.prepare("SELECT date, start, end FROM habit_slots WHERE habit_id = ? AND status = 'booked' AND date >= ? AND date <= ?").all(o.id, from, to) as Slot[]),
				...(open ? ((JSON.parse(open.data) as { slots?: Slot[] }).slots ?? []) : [])
			];
			const done = o.history.filter((c) => c.done && c.date >= from && c.date <= to).map((c) => ({ date: c.date, start: '', end: '' }));
			return [...slots, ...done].map((s) => ({ date: s.date, start: s.start, end: s.end, sport: both }));
		});
}

const view = (id: number) => habitViews().find((h) => h.id === id);
export type Suggested = Slot & { habit_id: number; name: string; sport: boolean };
/** Para la llamada de planificación: las sesiones que faltan en esas semanas y dónde caben, sin proponerlas ni reservarlas */
export async function suggest(mondays: string[]): Promise<Suggested[]> {
	const out: Suggested[] = [];
	for (const h of habitViews()) {
		if (!h.weekly) continue;
		for (const monday of mondays) {
			if (restWeeks(h.id)?.(monday)) continue;
			// El gym y correr, mejor en días distintos; con lo demás basta con no pisarse
			const also = out.map((s) => ({ ...s, sport: s.sport && sport(h) }));
			for (const s of await find(h, monday, missing(h, monday), { also })) out.push({ ...s, habit_id: h.id, name: h.name, sport: sport(h) });
		}
	}
	return out;
}

/** Vigila como sesión de ese hábito un evento que ya está en el calendario */
export function trackSlot(habitId: number, s: Slot, calendarId: string, eventId: string) {
	db.prepare('INSERT INTO habit_slots (habit_id, date, start, end, calendar_id, event_id, created_at) VALUES (?,?,?,?,?,?,?)').run(habitId, s.date, s.start, s.end, calendarId, eventId, Date.now());
}

/** Cuántas sesiones faltan por hacer o reservar esa semana */
function missing(h: HabitView, monday: string): number {
	const booked = slotsOf(h.id, monday).filter((s) => s.status === 'booked').length;
	return (h.weekly ?? 0) - booked - (monday === mondayOf(localParts().date) ? h.weekDone : 0);
}

// ---- Proponer la semana ------------------------------------------------------------------------

type Opts = { avoid?: string[]; /** La has pedido en la web: no hace falta avisarte al móvil */ quiet?: boolean };

/** Propone las sesiones que faltan. null si no falta ninguna o no queda hueco. */
export async function proposeWeek(h: HabitView, monday: string, opts: Opts = {}): Promise<Nudge | null> {
	const want = missing(h, monday);
	const slots = await find(h, monday, want, { avoid: opts.avoid });
	if (!slots.length) return null;
	// La anterior sin contestar deja de valer
	for (const old of openPlans(h.id)) db.prepare("UPDATE nudges SET answer = 'otras', answered_at = ? WHERE id = ?").run(Date.now(), old.id);
	const next = monday > localParts().date;
	const short = slots.length < want ? `\nNo me caben ${want}: es lo que deja libre tu calendario.` : '';
	const n = create('plan', `plan:${h.id}`, `${h.name}: ${next ? 'la semana que viene' : 'esta semana'}`, `${slots.map(line).join('\n')}${short}`, {
		label: h.name,
		habit_id: h.id,
		slots,
		avoid: [...(opts.avoid ?? []), ...slots.map(slotKey)],
		quiet: opts.quiet,
		path: '/objetivos'
	});
	if (!opts.quiet) await deliver(n);
	return n;
}

const openPlans = (habitId: number) => db.prepare("SELECT id, data, created_at FROM nudges WHERE kind = 'plan' AND key = ? AND answer = ''").all(`plan:${habitId}`) as { id: number; data: string; created_at: number }[];
export const openPlanId = (habitId: number): number | null => openPlans(habitId).at(-1)?.id ?? null;

async function book(h: Habit, s: Slot) {
	const { runAction } = await import('./actions');
	const r = await runAction('create_event', { title: h.name, date: s.date, start: s.start, end: s.end, description: 'Reservado por TARS. Si no lo haces, te lo cambia de día.' }, `Crear evento · ${h.name}`);
	if (r.view.status !== 'done') throw new Error(r.view.detail ?? 'No he podido crear el evento');
	const undo = db.prepare('SELECT undo FROM actions WHERE id = ?').get(r.view.id) as { undo: string };
	const e = (JSON.parse(undo.undo) as { args: { id: string; calendarId: string } }).args;
	trackSlot(h.id, s, e.calendarId, e.id);
}

/** Reserva los huecos de una propuesta que aún no hayan pasado. Devuelve lo que se dice. */
export async function bookSlots(habitId: number, slots: Slot[]): Promise<string> {
	const h = getHabit(habitId);
	if (!h) throw new Error('Ese hábito ya no existe');
	const left = slots.filter((s) => startsAt(s) > Date.now() - 5 * 60_000);
	if (!left.length) throw new Error('Esos huecos ya han pasado');
	const have = new Set(left.flatMap((s) => slotsOf(h.id, mondayOf(s.date))).map(slotKey));
	// Si falla a medias, volver a pulsar sigue por donde iba
	for (const s of left) if (!have.has(slotKey(s))) await book(h, s);
	return left.length === 1 ? `📅 ${h.name}, ${sayDay(left[0].date)} a las ${left[0].start}` : `📅 ${left.length} sesiones de ${h.name} en tu calendario`;
}

// ---- Lo que contestas ---------------------------------------------------------------------------

/** Los botones propios de estas propuestas. Devuelve la respuesta que se guarda y lo que se dice. */
export async function answerPlan(n: Nudge, op: string): Promise<{ answer: string; text: string }> {
	const h = view(n.data.habit_id!);
	if (!h) throw new Error('Ese hábito ya no existe');
	const slots = n.data.slots ?? [];
	const row = n.data.slot_id ? (db.prepare('SELECT * FROM habit_slots WHERE id = ?').get(n.data.slot_id) as SlotRow | undefined) : undefined;
	switch (op) {
		case 'plansi':
			return { answer: 'reserva', text: await bookSlots(h.id, slots) };
		case 'otras': {
			const next = await proposeWeek(h, mondayOf(slots[0].date), { avoid: n.data.avoid, quiet: n.data.quiet });
			if (!next) throw new Error('No me quedan más huecos esa semana. Cambia los días o las horas en Ajustes › Hábitos');
			return { answer: 'otras', text: 'Te propongo otras horas' };
		}
		case 'planno':
			return { answer: 'no', text: 'Vale, esa semana no te reservo nada' };
		case 'yafui': {
			if (row?.status === 'booked') await moveBack(row);
			setLog(h.id, n.data.old!.date, h.kind === 'bool' ? 1 : (h.goal ?? 1));
			return { answer: 'hecho', text: `✓ ${h.name} marcado. El evento vuelve a su sitio` };
		}
		case 'despierta': {
			const { scheduleWake } = await import('./calls');
			const w = n.data.wake!;
			scheduleWake(localToDate(w.date, w.time));
			return { answer: 'hecho', text: `📞 Te llamo a las ${w.time}` };
		}
		case 'quitar': {
			if (row?.status === 'booked') {
				// Has pulsado «Quitar»: esa es la confirmación
				const { runAction, confirmAction } = await import('./actions');
				const r = await runAction('delete_event', { calendar_id: row.calendar_id, event_id: row.event_id, title: h.name }, `Borrar evento · ${h.name}`);
				const done = await confirmAction(r.view.id);
				if (done.status !== 'done') throw new Error(done.detail ?? 'No he podido quitar el evento');
				setStatus(row.id, 'dropped');
			}
			return { answer: 'no', text: 'Quitado del calendario' };
		}
		default:
			return { answer: 'voy', text: 'Vale' };
	}
}

// ---- Vigilar las reservadas ---------------------------------------------------------------------

/** Si has movido o borrado el evento en Google Calendar, manda lo que diga el calendario */
export async function sync(s: SlotRow): Promise<SlotRow | null> {
	const e = await google.getEvent(s.calendar_id, s.event_id).catch((err) => {
		if (/^Google (404|410)/.test(err instanceof Error ? err.message : String(err))) return null;
		throw err;
	});
	if (!e || e.status === 'cancelled' || !e.start.dateTime || !e.end.dateTime) {
		setStatus(s.id, 'dropped');
		return null;
	}
	const a = localParts(new Date(e.start.dateTime));
	const b = localParts(new Date(e.end.dateTime));
	const hm = (p: typeof a) => `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
	const now = { ...s, date: a.date, start: hm(a), end: hm(b) };
	if (slotKey(now) !== slotKey(s) || now.end !== s.end) db.prepare('UPDATE habit_slots SET date = ?, start = ?, end = ? WHERE id = ?').run(now.date, now.start, now.end, s.id);
	return now;
}

/** Al final sí lo hiciste: el evento vuelve al día en que fue */
async function moveBack(s: SlotRow) {
	const old = db.prepare('SELECT * FROM habit_slots WHERE id = ?').get(s.moved_from) as SlotRow | undefined;
	if (!old) return;
	await google.updateEvent(s.calendar_id, s.event_id, { date: old.date, start: old.start, end: old.end });
	setStatus(s.id, 'dropped');
	setStatus(old.id, 'done');
}

async function relocate(h: HabitView, s: SlotRow) {
	const monday = mondayOf(s.date);
	// De otra semana (el dashboard ha estado parado) o con la meta ya cumplida: no hay nada que recuperar
	if (monday !== mondayOf(localParts().date) || h.weekDone >= (h.weekly ?? 0)) return void setStatus(s.id, 'missed');
	const [to] = await find(h, monday, 1, { skip: s.event_id });
	const which = s.date === localParts().date ? 'de hoy' : `del ${DAY_NAMES[weekdayOf(s.date)].toLowerCase()}`;
	if (!to) {
		setStatus(s.id, 'missed');
		const mini = h.min_goal && h.kind === 'bool' ? ` Aunque sean ${h.min_goal} minutos, cuentan.` : '';
		const n = create('plan', `hueco:${h.id}`, `${h.name}: sin hueco para recuperarlo`, `No veo sitio en lo que queda de semana para la sesión ${which}.${mini}`, { label: h.name, habit_id: h.id, path: '/objetivos' });
		db.prepare("UPDATE nudges SET answer = 'visto', answered_at = ? WHERE id = ?").run(Date.now(), n.id);
		return void (await deliver({ ...n, answer: 'visto' }));
	}
	const { runAction } = await import('./actions');
	const r = await runAction('update_event', { calendar_id: s.calendar_id, event_id: s.event_id, title: h.name, date: to.date, start: to.start, end: to.end }, `Mover evento · ${h.name}`);
	if (r.view.status !== 'done') throw new Error(r.view.detail ?? 'no se ha podido mover el evento');
	setStatus(s.id, 'missed');
	const id = Number(
		db.prepare('INSERT INTO habit_slots (habit_id, date, start, end, calendar_id, event_id, moved_from, created_at) VALUES (?,?,?,?,?,?,?,?)').run(h.id, to.date, to.start, to.end, s.calendar_id, s.event_id, s.id, Date.now()).lastInsertRowid
	);
	const n = create('movido', `movido:${s.id}`, to.date === s.date ? `${h.name}: hoy, a las ${to.start}` : `${h.name}: te lo paso ${sayDay(to.date).replace(/^(el )?/, (x) => (x ? 'al ' : 'a '))}`, `La sesión ${which} no consta como hecha. Te la he puesto ${to.date === s.date ? 'hoy mismo,' : sayDay(to.date)} de ${to.start} a ${to.end}. Llevas ${h.weekDone} de ${h.weekly} esta semana.`, {
		label: h.name,
		habit_id: h.id,
		slot_id: id,
		old: { date: s.date, start: s.start, end: s.end },
		path: '/objetivos'
	});
	await deliver(n);
}

/** La hora de levantarse para esa sesión */
const wakeFor = (s: Slot, prep: number) => minutesToHHMM(Math.max(0, hhmmToMinutes(s.start) - prep));

/**
 * Las sesiones de antes de trabajar: la noche antes te las recuerda (y ofrece llamarte) y, a la hora
 * de levantarte, manda un aviso que suena aunque haya silencio.
 */
export async function runEarly(now = localParts()): Promise<void> {
	const m = mornings();
	if (!m.remind || !calendarReady()) return;
	const min = now.hour * 60 + now.minute;
	const evening = min >= 21 * 60 && min < 23 * 60 + 30;
	if (!evening && min >= EARLY_MAX) return;
	const date = evening ? addDays(now.date, 1) : now.date;
	const rows = db.prepare("SELECT * FROM habit_slots WHERE status = 'booked' AND date = ? AND start < ? ORDER BY start").all(date, minutesToHHMM(EARLY_MAX)) as SlotRow[];
	for (const row of rows) {
		const at = hhmmToMinutes(row.start);
		if (!evening && (min < at - m.prep || min >= at)) continue;
		const key = `${evening ? 'madruga' : 'arriba'}:${row.id}:${slotKey(row)}`;
		if (db.prepare('SELECT 1 FROM notifications_sent WHERE key = ?').get(key)) continue;
		const h = view(row.habit_id);
		if (!h || (h.doneToday && !evening)) continue;
		// Si has movido el evento, la próxima vuelta ya lo mira con su hora nueva
		const s = await sync(row);
		if (!s || slotKey(s) !== slotKey(row) || !once(key)) continue;
		const work = m.work[weekdayOf(s.date)];
		const { routineOn } = await import('./training');
		const routine = routineOn(h.id, s.date);
		const rest = `${routine ? `${routine}. ` : ''}Acabas a las ${s.end}${work && work > s.end ? ` y trabajas a las ${work}` : ''}.`;
		if (!evening) {
			const n = create('madruga', key, `${h.name} a las ${s.start}`, rest, { label: h.name, habit_id: h.id, path: '/objetivos' });
			db.prepare("UPDATE nudges SET answer = 'visto', answered_at = ? WHERE id = ?").run(Date.now(), n.id);
			await deliver({ ...n, answer: 'visto' }, { timed: true, ttlMin: 30 });
			continue;
		}
		const { callsEnabled, nextWake } = await import('./calls');
		const time = wakeFor(s, m.prep);
		const set = nextWake();
		const p = set ? localParts(new Date(set.at)) : null;
		const already = p?.date === s.date ? minutesToHHMM(p.hour * 60 + p.minute) : null;
		const offer = callsEnabled() && !already;
		const n = create('madruga', key, `Mañana, ${h.name} a las ${s.start}`, `${already ? `Ya tienes el despertador a las ${already}.` : `En pie a las ${time}.`} ${rest}`, {
			label: h.name,
			habit_id: h.id,
			...(offer ? { wake: { date: s.date, time } } : {}),
			path: '/objetivos'
		});
		if (!offer) db.prepare("UPDATE nudges SET answer = 'visto', answered_at = ? WHERE id = ?").run(Date.now(), n.id);
		await deliver(getNudge(n.id)!, { timed: true });
	}
}

let checking = false;
/** Lo llama la ronda de TARS (fuera del silencio y de las pausas). Cada cinco minutos basta. */
export async function runPlans(now = localParts()): Promise<void> {
	if (checking || now.minute % 5 || !calendarReady()) return;
	checking = true;
	try {
		const monday = mondayOf(now.date);
		const due = db.prepare("SELECT * FROM habit_slots WHERE status = 'booked' AND date <= ? ORDER BY date, start").all(now.date) as SlotRow[];
		for (const s of due) {
			const h = view(s.habit_id);
			if (!h || !h.weekly) {
				setStatus(s.id, 'dropped');
				continue;
			}
			if (h.history.find((c) => c.date === s.date)?.done) setStatus(s.id, 'done');
			else if (Date.now() > endsAt(s) + GRACE) {
				const cur = await sync(s);
				if (!cur) continue;
				if (h.history.find((c) => c.date === cur.date)?.done) setStatus(s.id, 'done');
				else if (Date.now() > endsAt(cur) + GRACE) await relocate(h, cur);
			}
		}
		// Ya la había pasado de día y el entreno llega tarde (el móvil sin cobertura, lo marcas luego)
		const moved = db.prepare("SELECT s.*, o.date AS was FROM habit_slots s JOIN habit_slots o ON o.id = s.moved_from WHERE s.status = 'booked'").all() as (SlotRow & { was: string })[];
		for (const s of moved) {
			if (!view(s.habit_id)?.history.find((c) => c.date === s.was)?.done) continue;
			await moveBack(s);
			settleNudge(`movido:${s.moved_from}`, 'hecho');
		}
		// En mitad de un evento no se propone nada: espera a que acabe
		const hhmm = now.hour * 60 + now.minute;
		const free = async () => !(await busyDays(now.date, now.date))[0].busy.some((b) => hhmm >= b.start && hhmm < b.end);
		for (const h of habitViews()) {
			if (!h.weekly) continue;
			// Meta cumplida y aún hay una sesión puesta: ¿la quito?
			const extra = slotsOf(h.id, monday).filter((s) => s.status === 'booked' && startsAt(s) > Date.now()).at(-1);
			if (extra && h.weekDone >= h.weekly && (await free()) && once(`sobra:${extra.id}`)) {
				const n = create('sobra', `sobra:${extra.id}`, `${h.name}: meta cumplida`, `Llevas ${h.weekDone} de ${h.weekly} esta semana y aún tienes reservado ${sayDay(extra.date)} a las ${extra.start}. ¿Lo quito o vas igual?`, { label: h.name, habit_id: h.id, slot_id: extra.id, path: '/objetivos' });
				await deliver(n);
			}
			if (!h.plan || hhmm < 9 * 60) continue;
			// El domingo por la tarde, la semana que viene; si no, lo que falte de esta
			const target = now.weekday === 6 ? (hhmm >= 18 * 60 ? addDays(monday, 7) : null) : monday;
			const key = `plan.last:${h.id}`;
			if (!target || getSetting(key) >= target || missing(h, target) <= 0 || restWeeks(h.id)?.(target) || !(await free())) continue;
			// Si el calendario falla, lo vuelve a intentar; si no hay hueco, hasta la semana que viene nada
			await proposeWeek(h, target);
			setSetting(key, target);
		}
	} finally {
		checking = false;
	}
}

// ---- Para la web -----------------------------------------------------------------------------------

/** Las sesiones de esta semana y la que viene, y la propuesta sin contestar */
export function planView(h: HabitView) {
	const monday = mondayOf(localParts().date);
	const today = localParts().date;
	return {
		slots: [...slotsOf(h.id, monday), ...slotsOf(h.id, addDays(monday, 7))].map((s) => ({ id: s.id, date: s.date, label: shortDate(s.date), start: s.start, end: s.end, done: s.status === 'done' || !!h.history.find((c) => c.date === s.date)?.done, today: s.date === today })),
		open: openPlanId(h.id),
		missing: Math.max(0, missing(h, monday))
	};
}

/** «Buscar huecos» en Hábitos: lo que falta de esta semana o, si no cabe nada, la que viene */
export async function proposeNow(id: number): Promise<Nudge> {
	const h = view(id);
	if (!h?.weekly) throw new Error('Ese hábito no tiene meta semanal');
	if (!calendarReady()) throw new Error('Conecta Google Calendar en Ajustes › Integraciones');
	const monday = mondayOf(localParts().date);
	const n = (await proposeWeek(h, monday, { quiet: true })) ?? (await proposeWeek(h, addDays(monday, 7), { quiet: true }));
	if (!n) throw new Error('No hay huecos libres en esos días y horas');
	return n;
}
