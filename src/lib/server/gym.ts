// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que llega de openGym, por su aviso o por su API: guarda la fuerza, manda las carreras al plan de
// correr y marca el hábito, tocara ese día o no. También el reparto de rutinas y los nombres de los
// ejercicios. Las cuentas, en gym-rules.ts.
import { config, integrations } from './config';
import { db, getSetting, setSetting } from './db';
import { groupOf, guessGroup, parseWeek, toEvents, toRuns, toWeek, type Named } from './gym-rules';
import { getLog, listHabits, setLog, type Habit } from './habits';
import { parseGymEvent, type GymEvent } from './habit-rules';
import { importRun, runHabitId, runStart } from './run';
import { parseGymRun } from './run-rules';
import { isGym, parseWorkout, type Exercise, type Workout } from './training-rules';
import { addDays, localParts } from '#lib/time.ts';

/** El hábito del gym: el que va con openGym (y no es correr) o, si no, por el nombre */
export function gymHabit<T extends Habit>(all: T[], runId: number | null): T | null {
	const rest = all.filter((h) => h.id !== runId);
	return rest.find((h) => h.source === 'opengym' && h.source_ref !== 'cardio') ?? rest.find(isGym) ?? null;
}

// ---- El reparto -------------------------------------------------------------------------------

const WEEK = 'gym.week';
/** Qué rutina toca cada día, lunes primero. null = sin poner */
export function routineWeek(): string[] | null {
	try {
		const w = parseWeek(JSON.parse(getSetting(WEEK, 'null')));
		return w?.some(Boolean) ? w : null;
	} catch {
		return null;
	}
}
export const saveRoutineWeek = (w: string[]) => setSetting(WEEK, JSON.stringify(w));

// ---- Guardar un entreno -----------------------------------------------------------------------

export function saveWorkout(w: Workout) {
	if (!w.exercises.length) return;
	db.prepare(
		`INSERT INTO workouts (id, date, name, minutes, exercises, records, unit, created_at) VALUES (?,?,?,?,?,?,?,?)
		 ON CONFLICT(id) DO UPDATE SET date = excluded.date, name = excluded.name, minutes = excluded.minutes, exercises = excluded.exercises, records = excluded.records, unit = excluded.unit`
	).run(w.id, w.date, w.name, w.minutes, JSON.stringify(w.exercises), JSON.stringify(w.records), w.unit, Date.now());
}

/** true la primera vez que se ve ese entreno: lo que desmarques después no se vuelve a marcar */
const firstTime = (id: string) => db.prepare('INSERT OR IGNORE INTO gym_seen (id) VALUES (?)').run(id).changes === 1;

/** Por qué un entreno no cuenta para ese hábito, o null si cuenta */
export function whyNot(h: Habit, gym: GymEvent, isRun: boolean, runId: number | null): string | null {
	// Con el gym y correr por separado, cada uno se queda con lo suyo; si openGym no da el detalle, cuenta
	if (h.source === 'opengym' && h.source_ref && gym.what && gym.what !== h.source_ref) return isRun ? 'apuntado en correr' : gym.what === 'cardio' ? 'solo cardio' : 'es de fuerza';
	// Con el plan de correr, la bici y la elíptica no son correr, y correr no es gym
	if (runId !== null && gym.what && (h.id === runId) !== isRun) return isRun ? 'apuntado en correr' : 'no es correr';
	return h.kind === 'bool' && h.min_goal !== null && gym.minutes !== null && gym.minutes < h.min_goal ? 'demasiado corto' : null;
}

export function mark(h: Habit, day: string, gym: GymEvent): number {
	// openGym puede repetir un envío: se queda con el entreno más largo del día, no los suma
	const v = h.kind === 'time' ? Math.max(getLog(h.id, day) ?? 0, gym.minutes ?? 0) : h.kind === 'bool' ? 1 : (h.goal ?? 1);
	setLog(h.id, day, v);
	return v;
}

/** Un entreno terminado, con la forma del aviso de openGym. `gym`: el hábito del gym, si ha contado para él */
export function takeWorkout(b: unknown, gym: GymEvent, day: string): { isRun: boolean; first: boolean; gym: Habit | null } {
	const runId = runHabitId();
	const w = parseWorkout(b);
	const first = w ? firstTime(w.id) : true;
	const ran = parseGymRun(b);
	const isRun = !!ran?.onlyRun && runId !== null;
	if (isRun) {
		if (first) importRun(day, ran.km, ran.minutes, 'opengym');
		return { isRun, first, gym: null };
	}
	if (w && gym.what !== 'cardio') saveWorkout(w);
	const h = gymHabit(listHabits(), runId);
	if (!h || !first || whyNot(h, gym, false, runId)) return { isRun, first, gym: null };
	mark(h, day, gym);
	return { isRun, first, gym: h };
}

// ---- Traer lo que hay en openGym ----------------------------------------------------------------

const REV = 'opengym.rev';
const THEIRS = 'opengym.week';

/** Su plan semanal en openGym y los nombres de sus rutinas, de la última vez que se leyó */
export function theirWeek(): { week: string[]; routines: string[] } | null {
	try {
		return JSON.parse(getSetting(THEIRS, 'null'));
	} catch {
		return null;
	}
}

let syncing = false;
/** Entrenos nuevos, corregidos o borrados. Si no ha cambiado nada desde la última vez, no lee más. */
export async function syncGym(force = false): Promise<{ workouts: number; fresh: number } | null> {
	if (!integrations.opengym() || syncing) return null;
	syncing = true;
	try {
		const { revision, state } = await import('./integrations/opengym');
		const rev = await revision();
		// Si cambia el plan de correr, cambia qué carreras interesan
		const key = `${rev}:${runStart() ?? ''}`;
		if (!force && key === getSetting(REV)) return null;
		const startedAt = Date.now();
		const s = await state();
		const names = catalogue();
		const events = toEvents(s, (id) => names.get(id)?.name ?? undefined);
		const today = localParts().date;
		const runId = runHabitId();
		const from = runStart() && addDays(runStart()!, -28);
		const asks = new Set<string>();
		let fresh = 0;
		db.transaction(() => {
			for (const { id, date, event } of events) {
				const gym = parseGymEvent(event);
				if (!gym || date > today) continue;
				const ran = parseGymRun(event);
				// Las carreras de mucho antes del plan no dicen nada de cómo estás hoy
				if (ran?.onlyRun && (runId === null || !from || date < from)) continue;
				const seen = !!db.prepare('SELECT 1 FROM gym_seen WHERE id = ?').get(id);
				const r = takeWorkout(event, gym, date);
				if (!seen) fresh++;
				if (!seen && r.isRun) asks.add(date);
			}
			if (runId !== null && from)
				for (const a of toRuns(s)) {
					if (a.date < from || a.date > today || !firstTime(`act:${a.id}`)) continue;
					importRun(a.date, a.km, a.minutes, 'opengym');
					asks.add(a.date);
					fresh++;
				}
			// Lo que ya no está allí se quita aquí; si no llega ninguno, algo va mal y no se toca nada
			if (events.length) {
				const have = new Set(events.map((e) => e.id));
				for (const { id } of db.prepare('SELECT id FROM workouts WHERE created_at < ?').all(startedAt) as { id: string }[]) if (!have.has(id)) db.prepare('DELETE FROM workouts WHERE id = ?').run(id);
			}
			setSetting(THEIRS, JSON.stringify(toWeek(s)));
			setSetting(REV, key);
		})();
		if (asks.has(today)) {
			const { trainingEnded } = await import('./training-live');
			const { askFeel } = await import('./run');
			trainingEnded();
			await askFeel(today).catch(() => {});
		}
		return { workouts: events.length, fresh };
	} finally {
		syncing = false;
	}
}

// ---- Nombres y músculos -------------------------------------------------------------------------

// openGym manda el número del ejercicio y su nombre en inglés. El nombre en español y el músculo están
// en su catálogo público: se pide solo el de los que haces, una vez.
const CATALOGUE = 'https://raw.githubusercontent.com/DuarteSantos8/openGym/main/catalogue';
type Known = { id: string; name: string | null; part: string | null; target: string | null };

const catalogue = () => new Map((db.prepare('SELECT id, name, part, target FROM gym_exercises').all() as Known[]).map((x) => [x.id, x]));

async function fetchJson(path: string): Promise<Record<string, unknown> | null> {
	const res = await fetch(`${CATALOGUE}/${path}`, { signal: AbortSignal.timeout(20_000) });
	if (res.status === 404) return null;
	if (!res.ok) throw new Error(`catálogo de openGym: ${res.status}`);
	return (await res.json()) as Record<string, unknown>;
}

let retryAt = 0;
export async function learnExercises(): Promise<number> {
	if (config.demo || Date.now() < retryAt) return 0;
	const known = catalogue();
	const rows = db.prepare('SELECT exercises FROM workouts').all() as { exercises: string }[];
	const ids = [...new Set(rows.flatMap((r) => (JSON.parse(r.exercises) as Exercise[]).map((e) => e.id)))].filter((id) => /^\d{4,5}$/.test(id) && !known.has(id));
	if (!ids.length) return 0;
	try {
		const es = (await fetchJson('i18n/es.json')) as Record<string, { name?: string }> | null;
		const put = db.prepare('INSERT OR REPLACE INTO gym_exercises (id, name, part, target) VALUES (?,?,?,?)');
		for (const id of ids) {
			let x = await fetchJson(`exercises/${id}.json`);
			// Las variantes solo dicen de cuál lo son
			const parent = !x?.bodyPart && typeof x?.variantOf === 'string' && /^\d{4,5}$/.test(x.variantOf) ? x.variantOf : null;
			if (parent) x = { ...(await fetchJson(`exercises/${parent}.json`)), ...x };
			const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 120) : null);
			put.run(id, text(es?.[id]?.name) ?? (parent && text(es?.[parent]?.name)) ?? null, text(x?.bodyPart), text(x?.target));
		}
		return ids.length;
	} catch (e) {
		retryAt = Date.now() + 60 * 60_000;
		throw e;
	}
}

/** Los ejercicios con su nombre en español y su músculo */
export function named(list: Exercise[], known: Map<string, Known>): Named[] {
	return list.map((e) => {
		const k = known.get(e.id);
		const name = k?.name ?? e.name;
		return { ...e, name, group: k?.part || k?.target ? groupOf(k.part ?? undefined, k.target ?? undefined) : guessGroup(e.name) };
	});
}
export { catalogue };

/** Lo llama el planificador cada pocos minutos */
export async function gymRound() {
	await syncGym();
	await learnExercises();
}
