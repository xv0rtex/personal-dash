// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La media maratón: el plan guardado, las carreras y lo que se enseña. Las cuentas, en run-rules.ts.
// Correr es además un hábito normal («Correr», 3 por semana): racha, huecos y avisos van por ahí.
import { db, deleteSetting, getSetting } from './db';
import { createHabit, getHabit, listHabits, setLog, updateHabit } from './habits';
import { mergeRun,
	adviceFor, buildPlan, DEFAULT_PACE, FEEL_REPLY, mondayOf, paceOf, PHASES, place, repeatWeek, replan, resume, sessionDates, sessionSteps, sessionTitle, totalMinutes, unitOf, weeksShort,
	type Feel, type Placed, type PlanWeek, type Run, type RunConfig
} from './run-rules';
import { loadPlan as load, storePlan as store, weeksOf, type Saved } from './run-store';
import { addDays, daysBetween, localParts, weekdayOf } from '#lib/time.ts';

export type RunRow = Run & { source: string };

/** El hábito de correr, si hay plan */
export const runHabitId = (): number | null => load()?.habit ?? null;

/** El día en que empieza el plan, si hay */
export const runStart = (): string | null => load()?.cfg.start ?? null;

const NAME = 'Correr';
/** El hábito que ya tengas con ese nombre o uno nuevo; sus días, los del plan */
function linkHabit(id: number | undefined, days: number[]): number {
	const mask = Array.from({ length: 7 }, (_, i) => (days.includes(i) ? '1' : '0')).join('');
	const h = (id && getHabit(id)) || listHabits().find((x) => x.name.trim().toLowerCase() === NAME.toLowerCase());
	if (!h) return createHabit({ name: NAME, kind: 'bool', goal: null, unit: null, days: mask, weekly: 3, plan: true, early: true, session_min: 45, reminder_time: null, source: 'opengym', source_ref: 'cardio' });
	if (h.days !== mask) updateHabit(h.id, { ...h, plan: !!h.plan, early: !!h.early, days: mask });
	return h.id;
}

export function savePlan(cfg: RunConfig) {
	const old = load();
	const fresh = !old || old.cfg.start !== cfg.start || old.cfg.level !== cfg.level;
	const daysChanged = !old || old.cfg.days.join() !== cfg.days.join();
	const alive = old && getHabit(old.habit) ? old.habit : undefined;
	store({
		cfg,
		weeks: fresh ? buildPlan(cfg) : old.cfg.race === cfg.race || old.paused ? old.weeks : replan(old.weeks, cfg.race, localParts().date),
		...(old?.paused && !fresh ? { paused: old.paused } : {}),
		habit: alive && !daysChanged ? alive : linkHabit(alive, cfg.days)
	});
}

/** Repite esta semana la que viene o, si ya estaba puesto, lo quita */
function setRepeat(on: boolean) {
	const s = load();
	if (!s || s.paused) return;
	const today = localParts().date;
	const next = s.weeks.find((w) => w.monday === addDays(mondayOf(today), 7));
	if (on === (next?.extra === 'repetir')) return;
	store({ ...s, weeks: on ? repeatWeek(s.weeks, s.cfg.race, today) : replan(s.weeks, s.cfg.race, today) });
}

/** Para el plan. Si esta semana ya está hecha, desde la que viene; las sesiones reservadas dejan de vigilarse */
function pause() {
	const s = load();
	const v = runView();
	if (!s || !v || s.paused || v.ended) return;
	const cur = v.weeks[v.current];
	store({ ...s, paused: cur.now && cur.done >= cur.sessions.length ? addDays(cur.monday, 7) : cur.monday });
	db.prepare("UPDATE habit_slots SET status = 'dropped' WHERE habit_id = ? AND status = 'booked'").run(s.habit);
}

/** Vuelve: esta misma semana si es lunes o martes (o si paraste en ella); si no, el lunes que viene */
function unpause() {
	const s = load();
	if (!s?.paused) return;
	const today = localParts().date;
	const monday = mondayOf(today);
	const restart = s.paused >= monday ? s.paused : weekdayOf(today) <= 1 ? monday : addDays(monday, 7);
	store({ cfg: s.cfg, habit: s.habit, weeks: resume(s.weeks, s.paused, restart, s.cfg.race) });
}

/** Lo que se le puede hacer al plan, desde la web o desde TARS. `before` sirve para deshacerlo. */
export function planOp(op: string): { before: string; text: string } {
	const before = getSetting('run.plan', 'null');
	if (!load()) throw new Error('Aún no hay plan de correr. Se crea en Entreno');
	if (op === 'pausar') pause();
	else if (op === 'reanudar') unpause();
	else if (op === 'repetir' || op === 'seguir') setRepeat(op === 'repetir');
	else throw new Error('No sé hacer eso con el plan');
	if (getSetting('run.plan', 'null') === before) throw new Error('El plan ya estaba así');
	return { before, text: { pausar: 'Plan en pausa', reanudar: 'Plan en marcha otra vez', repetir: 'La semana que viene repites esta', seguir: 'La semana que viene sigues adelante' }[op]! };
}

/** Quita el plan; las carreras y el hábito se quedan */
export const removePlan = () => deleteSetting('run.plan');

// ---- Carreras ---------------------------------------------------------------------------------

export const getRun = (date: string) => db.prepare('SELECT date, km, minutes, feel, source FROM runs WHERE date = ?').get(date) as RunRow | undefined;

export function saveRun(r: Run & { source?: string }) {
	db.prepare(
		`INSERT INTO runs (date, km, minutes, feel, source, created_at) VALUES (?,?,?,?,?,?)
		 ON CONFLICT(date) DO UPDATE SET km = excluded.km, minutes = excluded.minutes, feel = excluded.feel, source = excluded.source`
	).run(r.date, r.km, r.minutes, r.feel, r.source ?? 'manual', Date.now());
	const h = runHabitId();
	if (h && getHabit(h)) setLog(h, r.date, 1);
}

/** La que llega sola (openGym, un atajo): si ese día ya había una más larga, o cómo te sentiste, se respeta */
export function importRun(date: string, km: number | null, minutes: number | null, source: string) {
	const old = getRun(date);
	const r = mergeRun(old ?? null, { km, minutes });
	if (r) saveRun({ date, ...r, feel: old?.feel ?? null, source });
}

export function deleteRun(date: string) {
	db.prepare('DELETE FROM runs WHERE date = ?').run(date);
	const h = runHabitId();
	if (h) setLog(h, date, null);
}

/** Las apuntadas y los días en que solo está marcado el hábito, de la última a la primera */
function allRuns(habit: number): RunRow[] {
	const runs = db.prepare('SELECT date, km, minutes, feel, source FROM runs').all() as RunRow[];
	const have = new Set(runs.map((r) => r.date));
	const ticks = db.prepare('SELECT date FROM habit_logs WHERE habit_id = ? AND value > 0').all(habit) as { date: string }[];
	return [...runs, ...ticks.filter((t) => !have.has(t.date)).map((t) => ({ date: t.date, km: null, minutes: null, feel: null, source: 'habito' }))].sort((a, b) => b.date.localeCompare(a.date));
}

/** Cómo te has sentido en una carrera que llegó sola */
export function setFeel(date: string, feel: string): string {
	db.prepare('UPDATE runs SET feel = ? WHERE date = ?').run(feel, date);
	return FEEL_REPLY[feel as Feel] ?? 'Apuntado';
}

/** Ha llegado una carrera sin que la apuntes: TARS pregunta qué tal, una vez por día */
export async function askFeel(date: string) {
	const r = getRun(date);
	if (!r || r.feel || date !== localParts().date) return;
	if (db.prepare("SELECT 1 FROM nudges WHERE kind = 'carrera' AND key = ?").get(`carrera:${date}`)) return;
	const { create, deliver } = await import('./tars');
	const what = [r.km ? `${String(r.km).replace('.', ',')} km` : '', r.minutes ? `${Math.round(r.minutes)} min` : ''].filter(Boolean).join(' en ');
	await deliver(create('carrera', `carrera:${date}`, 'Carrera apuntada', `${what ? `${what}. ` : ''}¿Cómo ha ido?`, { label: 'Correr', run: date, path: '/entreno' }));
}

const LIVE = 'run.live';
/** El Apple Watch avisa al empezar y al acabar el entreno; el tiempo es la diferencia. null = no cuenta */
export function watchEvent(event: 'inicio' | 'fin', now = Date.now()): { date: string } | null {
	if (event === 'inicio') {
		db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(LIVE, String(now));
		return null;
	}
	const start = Number(getSetting(LIVE, '0'));
	deleteSetting(LIVE);
	const min = start ? (now - start) / 60_000 : null;
	// Menos de cinco minutos es haberle dado sin querer
	if (min !== null && min < 5) return null;
	const date = localParts(new Date(now)).date;
	importRun(date, null, min !== null && min <= 360 ? Math.round(min) : null, 'reloj');
	return { date };
}

/** Cuánto hay que reservar ese día en el calendario: la tirada larga pide más que las otras dos */
export function runMinutesOn(habitId: number, date: string): number | undefined {
	const s = load();
	const w = s?.habit === habitId ? weeksOf(s).find((x) => x.monday === mondayOf(date)) : undefined;
	if (!s || !w || w.extra === 'pausa') return undefined;
	const u = unitOf(w);
	const k = sessionDates(w, s.cfg).indexOf(date);
	const min = k < 0 ? Math.max(...u.sessions.slice(0, 2).map((x) => totalMinutes(x))) : totalMinutes(u.sessions[k], paceOf(allRuns(s.habit)) ?? DEFAULT_PACE);
	return Math.ceil(min / 5) * 5;
}

// ---- Lo que se enseña ----------------------------------------------------------------------------

/** Los días de cada salida. Si TARS te ha reservado las tres en el calendario, mandan esos. */
function datesOf(w: PlanWeek, s: Saved): [string, string, string] {
	const own = sessionDates(w, s.cfg);
	if (w.unit === 'meta') return own;
	const booked = (db.prepare("SELECT DISTINCT date FROM habit_slots WHERE habit_id = ? AND date BETWEEN ? AND ? AND status IN ('booked', 'done') ORDER BY date").all(s.habit, w.monday, addDays(w.monday, 6)) as { date: string }[]).map((x) => x.date);
	if (booked.length !== 3) return own;
	// La larga, en el último de los tres; si coincide con tu día de tirada, en ese
	const long = booked.includes(own[2]) ? own[2] : booked[2];
	const [a, b] = booked.filter((d) => d !== long);
	return [a, b, long];
}

export function runView() {
	const s = load();
	if (!s) return null;
	const today = localParts().date;
	const runs = allRuns(s.habit);
	const own = paceOf(runs);
	const pace = own ?? DEFAULT_PACE;
	const monday = mondayOf(today);
	const placed: Placed<RunRow>[] = [];
	const plan = weeksOf(s, today);
	const weeks = plan.map((w, i) => {
		const off = w.extra === 'pausa';
		const u = off ? { ...unitOf(w), goal: undefined, sessions: [] } : unitOf(w);
		const dates = datesOf(w, s);
		const mine = place(runs, w.monday, dates);
		placed.push(...mine);
		const sessions = u.sessions.flatMap((x, k) => {
			// La semana de prueba: solo desde el día en que empiezas
			if (dates[k] < s.cfg.start) return [];
			const run = mine.find((r) => r.slot === k) ?? null;
			return { kind: x.kind, title: sessionTitle(x), steps: sessionSteps(x), km: x.km, timed: !!x.steps, minutes: totalMinutes(x, pace), date: dates[k], run };
		});
		// En pantalla, por orden de día (la larga puede no ser la última)
		sessions.sort((a, b) => a.date.localeCompare(b.date));
		return {
			n: i + 1,
			monday: w.monday,
			phase: PHASES[u.phase],
			goal: u.goal ?? null,
			extra: w.extra ?? null,
			now: w.monday === monday,
			past: w.monday < monday,
			km: Math.round(sessions.reduce((t, x) => t + x.km, 0) * 10) / 10,
			// Sin km apuntados, los de la salida que tocaba
			doneKm: Math.round(mine.reduce((t, r) => t + (r.km ?? (r.slot === null ? 0 : (u.sessions[r.slot]?.km ?? 0))), 0) * 10) / 10,
			done: sessions.filter((x) => x.run).length,
			sessions
		};
	});
	const cur = weeks.findIndex((w) => w.now);
	const started = today >= s.cfg.start;
	const upcoming = weeks.slice(Math.max(0, cur)).flatMap((w) => w.sessions.map((x) => ({ ...x, week: w.n })));
	const ended = cur < 0 && today > weeks[0].monday;
	// La siguiente sin hacer; si solo queda una atrasada de esta semana, esa
	const next = ended || s.paused ? null : (upcoming.find((x) => !x.run && x.date >= today && (cur < 0 || x.week === cur + 1)) ?? weeks[cur]?.sessions.map((x) => ({ ...x, week: cur + 1 })).find((x) => !x.run) ?? upcoming.find((x) => !x.run && x.date > today) ?? null);
	const goals = weeks.filter((w) => w.goal && !w.extra).map((w) => {
		const x = w.sessions.find((q) => q.kind === 'larga' || q.kind === 'carrera') ?? w.sessions[w.sessions.length - 1];
		return { label: w.goal!, week: w.n, date: x.date, done: !!x.run };
	});
	return {
		cfg: s.cfg,
		today,
		started,
		ended,
		weeks,
		current: cur < 0 ? (today > weeks[0].monday ? weeks.length - 1 : 0) : cur,
		next: next && { ...next, late: next.date < today, days: daysBetween(today, next.date) },
		doneToday: runs.some((r) => r.date === today),
		goals,
		finish: goals.at(-1)?.date ?? null,
		short: weeksShort(plan, s.cfg.race),
		spare: weeks.filter((w) => w.extra === 'mantener' && !w.past && !w.now).length,
		repeating: weeks[cur + 1]?.extra === 'repetir' && cur >= 0,
		pace: own,
		totalKm: Math.round(weeks.reduce((t, w) => t + w.doneKm, 0) * 10) / 10,
		runs: runs.slice(0, 60),
		advice: s.paused ? null : adviceFor(placed, plan, today),
		paused: s.paused ?? null,
		habit: getHabit(s.habit) ? s.habit : null
	};
}
export type RunView = NonNullable<ReturnType<typeof runView>>;
