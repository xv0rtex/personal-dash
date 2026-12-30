// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La fuerza por dentro: qué rutina toca cada día, los grupos musculares y las estadísticas.
// Sin base de datos ni red. Lo que manda openGym se lee en training-rules.ts.
import type { Exercise, SetRow, Workout } from './training-rules';
import { topSet } from './training-rules.ts';
import { addDays, weekdayOf } from '#lib/time.ts';

// ---- Las rutinas de la semana -----------------------------------------------------------------

const plain = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const number = (t: string) => /\b(?:dia|day)\s*(\d+)\b/.exec(plain(t))?.[1];

/** ¿Es la misma rutina? «Día 3 · Pierna y Core» y «Dia 3 - Pierna» lo son: con número, manda el número */
export function sameRoutine(a: string, b: string): boolean {
	const [x, y] = [number(a), number(b)];
	if (x && y) return x === y;
	const [p, q] = [plain(a), plain(b)];
	return !!p && !!q && (p === q || p.includes(q) || q.includes(p));
}

export const isLegDay = (name: string) => /\b(pierna|piernas|leg|legs|gluteos?|femoral(es)?|cuadriceps|squat|sentadillas?|lower)\b/.test(plain(name));

/** Siete textos, lunes primero; null si no vale */
export function parseWeek(v: unknown): string[] | null {
	return Array.isArray(v) && v.length === 7 ? v.map((x) => (typeof x === 'string' ? x.trim().replace(/\s+/g, ' ').slice(0, 60) : '')) : null;
}

export type RoutineDay = { gym: 'done' | 'due' | 'optional' | 'missed' | null; /** Nombres de lo que consta en openGym ese día */ did: string[] };

/**
 * La rutina de cada día de la semana. Lo hecho lleva el nombre que tenía en openGym. Lo que queda, la
 * de su día; si esa ya la has hecho o la sesión se ha movido a un día sin rutina, la primera pendiente.
 */
export function routinesFor(plan: string[], days: RoutineDay[]): (string | null)[] {
	const did = days.flatMap((d) => d.did);
	const left = new Set(plan.map((_, i) => i).filter((i) => plan[i] && !did.some((x) => sameRoutine(x, plan[i]))));
	const out: (string | null)[] = days.map((d, i) => (d.gym === 'done' ? (d.did[0] ?? (plan[i] || null)) : d.gym === 'missed' ? plan[i] || null : null));
	// Un día marcado sin detalle se da por hecho con la suya
	days.forEach((d, i) => d.gym === 'done' && !d.did.length && left.delete(i));
	const open = days.map((d, i) => i).filter((i) => days[i].gym === 'due' || days[i].gym === 'optional');
	for (const i of open) if (left.delete(i)) out[i] = plan[i];
	for (const i of open) {
		if (out[i]) continue;
		const next = [...left].sort((a, b) => a - b)[0];
		if (next === undefined) continue;
		left.delete(next);
		out[i] = plan[next];
	}
	return out;
}

/** El día en que pierna cae la víspera de la tirada larga; -1 si no pasa */
export const legsBeforeLong = (routines: (string | null)[], pending: boolean[], long: boolean[]): number => routines.findIndex((r, i) => !!r && pending[i] && isLegDay(r) && !!long[i + 1]);

// ---- Músculos ---------------------------------------------------------------------------------

export const GROUPS = ['Pecho', 'Espalda', 'Hombro', 'Bíceps', 'Tríceps', 'Pierna', 'Core', 'Otros'] as const;
export type Group = (typeof GROUPS)[number];

const PART: Record<string, Group> = { chest: 'Pecho', back: 'Espalda', shoulders: 'Hombro', waist: 'Core', 'upper legs': 'Pierna', 'lower legs': 'Pierna', 'lower arms': 'Otros', neck: 'Otros' };
const TARGET: [RegExp, Group][] = [
	[/tricep/, 'Tríceps'],
	[/bicep/, 'Bíceps'],
	[/quad|hamstring|glute|calves|adductor|abductor|hip flexor/, 'Pierna'],
	[/pectoral|chest/, 'Pecho'],
	[/lats|traps|upper back|spine/, 'Espalda'],
	[/delt/, 'Hombro'],
	[/abs|oblique/, 'Core']
];
/** Del catálogo de openGym (`bodyPart` y `target`, en inglés). null = cardio: no es fuerza */
export function groupOf(part: string | undefined, target: string | undefined): Group | null {
	if (part === 'cardio') return null;
	if (part && PART[part]) return PART[part];
	return TARGET.find(([re]) => re.test(target ?? ''))?.[1] ?? 'Otros';
}

const NAMES: [RegExp, Group][] = [
	[/\b(plancha|plank|crunch\w*|abdominal\w*|abs?|oblicuo\w*|core|sit ups?|leg raises?|elevacion(es)? de piernas?|russian twist|dead ?bug|rueda)\b/, 'Core'],
	[/\b(peso muerto rumano|romanian|curl femoral|leg curl|leg extension|leg press|prensa( de piernas?)?|sentadillas?|squats?|zancadas?|lunges?|femoral|gluteos?|glutes?|gemelos?|calf|hip thrust|split squat|step ups?|extension(es)? de (pierna|cuadriceps)\w*|pierna\w*)\b/, 'Pierna'],
	[/\b(triceps?|fondos|dips?|press frances|skull ?crushers?|pushdowns?|patada)\b/, 'Tríceps'],
	[/\b(press militar|overhead press|shoulder press|press de hombros?|hombros?|laterales?|lateral raises?|pajaros?|face pulls?|front raises?|arnold)\b/, 'Hombro'],
	[/\b(remo\w*|rows?|dominadas?|pull ?ups?|chin ?ups?|jalon\w*|pulldowns?|deadlifts?|peso muerto|espalda|encogimientos?|shrugs?)\b/, 'Espalda'],
	[/\b(curls?|biceps?|martillo)\b/, 'Bíceps'],
	[/\b(bench press|press de banca|press banca|press inclinado|press de pecho|chest|pecho|aperturas?|fly(es)?|flexiones|push ?ups?|cruces?)\b/, 'Pecho']
];
/** Por el nombre, mientras no se sabe por el catálogo o si es un ejercicio tuyo */
export const guessGroup = (name: string): Group => NAMES.find(([re]) => re.test(plain(name)))?.[1] ?? 'Otros';

// ---- Estadísticas -----------------------------------------------------------------------------

export type Named = Exercise & { group: Group | null };
export type Done = Omit<Workout, 'exercises'> & { exercises: Named[] };

const isCardio = (x: SetRow) => !!(x.minutes || x.km) && !x.reps && !x.weight;
const strength = (w: Done) => w.exercises.filter((e) => e.group !== null && !e.sets.every(isCardio));
const LB = 0.45359237;
const kilos = (v: number, unit: string) => (unit === 'lb' ? v * LB : v);

/** Kilos movidos: peso por repeticiones de cada serie, sumando los dos lados */
export const volumeOf = (w: Done): number => strength(w).reduce((t, e) => t + e.sets.reduce((s, x) => s + kilos(x.total ?? (x.weight ?? 0) * (x.reps ?? 0), w.unit), 0), 0);
export const setsOf = (w: Done): number => strength(w).reduce((t, e) => t + e.sets.length, 0);

/** Lo que levantarías una vez (Epley). Con más de 12 repeticiones ya no es fiable; sin peso, null */
export const oneRep = (x: SetRow): number | null => (x.weight && x.reps && x.reps <= 12 ? x.weight * (x.reps === 1 ? 1 : 1 + x.reps / 30) : null);

export type Totals = { workouts: number; sets: number; kg: number; minutes: number };
const totals = (l: Done[]): Totals => ({ workouts: l.length, sets: l.reduce((t, w) => t + setsOf(w), 0), kg: Math.round(l.reduce((t, w) => t + volumeOf(w), 0)), minutes: Math.round(l.reduce((t, w) => t + (w.minutes ?? 0), 0)) });

export type Progress = { id: string; name: string; group: Group; unit: string; points: { date: string; value: number }[]; /** Qué se mide: 1RM estimado, peso (con series largas), repeticiones o segundos */ kind: 'rm' | 'kg' | 'reps' | 'sec'; best: SetRow; change: number; times: number };

/** Los ejercicios que más repites, con su mejor marca de cada día */
export function progressOf(done: Done[], limit = 8): Progress[] {
	const by = new Map<string, { w: Done; e: Named }[]>();
	for (const w of [...done].sort((a, b) => a.date.localeCompare(b.date))) for (const e of strength(w)) by.set(e.id, [...(by.get(e.id) ?? []), { w, e }]);
	const out: Progress[] = [];
	for (const [id, list] of by) {
		const last = list.at(-1)!;
		const same = list.filter((x) => x.w.unit === last.w.unit);
		const kind = last.e.sets.some((x) => oneRep(x) !== null) ? 'rm' : last.e.sets.some((x) => x.weight) ? 'kg' : last.e.sets.some((x) => x.reps) ? 'reps' : 'sec';
		const value = (x: SetRow) => (kind === 'rm' ? oneRep(x) : kind === 'kg' ? (x.weight ?? null) : kind === 'reps' ? (x.reps ?? null) : (x.seconds ?? null)) ?? 0;
		const day = new Map<string, number>();
		for (const { w, e } of same) day.set(w.date, Math.max(day.get(w.date) ?? 0, ...e.sets.map(value)));
		const points = [...day].filter(([, v]) => v > 0).map(([date, v]) => ({ date, value: Math.round(v * 10) / 10 }));
		if (points.length < 2) continue;
		out.push({ id, name: last.e.name, group: last.e.group ?? 'Otros', unit: last.w.unit, points, kind, best: kind === 'rm' ? [...last.e.sets].sort((a, b) => value(b) - value(a))[0] : topSet(last.e.sets), change: Math.round((points.at(-1)!.value - points[0].value) * 10) / 10, times: points.length });
	}
	return out.sort((a, b) => b.times - a.times || b.points.at(-1)!.date.localeCompare(a.points.at(-1)!.date)).slice(0, limit);
}

export const WEEKS = 12;
/** Todo lo de la pestaña: 12 semanas, las 4 últimas frente a las 4 de antes, series por músculo y progreso */
export function statsOf(done: Done[], today: string) {
	const monday = addDays(today, -weekdayOf(today));
	const between = (from: string, to: string) => done.filter((w) => w.date >= from && w.date <= to);
	const weeks = Array.from({ length: WEEKS }, (_, i) => {
		const from = addDays(monday, (i - WEEKS + 1) * 7);
		return { monday: from, ...totals(between(from, addDays(from, 6))) };
	});
	const recent = between(addDays(today, -27), today);
	const before = between(addDays(today, -55), addDays(today, -28));
	const muscles = GROUPS.map((group) => ({ group, sets: recent.reduce((t, w) => t + strength(w).filter((e) => e.group === group).reduce((s, e) => s + e.sets.length, 0), 0) }));
	return {
		weeks,
		recent: totals(recent),
		/** null si aún no hay cuatro semanas anteriores con las que comparar */
		before: done.some((w) => w.date <= addDays(today, -49)) ? totals(before) : null,
		muscles: muscles.filter((m) => m.group !== 'Otros' || m.sets),
		progress: progressOf(done.filter((w) => w.date >= weeks[0].monday)),
		total: done.length,
		first: done.reduce<string | null>((m, w) => (!m || w.date < m ? w.date : m), null)
	};
}
export type GymStats = ReturnType<typeof statsOf>;

// ---- Lo que da la API de openGym ----------------------------------------------------------------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((x) => x !== null) : []);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);

function toSet(s: Obj): Obj {
	const sides = obj(s.sides);
	const [l, r] = [obj(sides?.L), obj(sides?.R)];
	if (l && r) return { sides: { left: toSet(l), right: toSet(r) }, ...(warm(s) ? { warmup: true } : {}) };
	const o = { weight: num(s.w), reps: num(s.r), seconds: num(s.sec), minutes: num(s.min), speedKmh: num(s.speed), distanceKm: num(s.km) || undefined, warmup: warm(s) || undefined };
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}
const warm = (s: Obj) => (s.phase ? s.phase === 'warmup' : s.warmup === true);
const wasDone = (s: Obj) => {
	const sides = obj(s.sides);
	return sides ? obj(sides.L)?.done === true || obj(sides.R)?.done === true : s.done === true;
};

/** Los entrenos guardados, con la misma forma que manda el aviso «Workout finished» */
export function toEvents(state: unknown, nameOf: (id: string) => string | undefined): { id: string; date: string; event: unknown }[] {
	const s = obj(state);
	const own = new Map(objs(s?.customEx).map((c) => [String(c.id), String(c.name ?? '')]));
	const name = (id: string) => own.get(id) || nameOf(id) || `Ejercicio ${id}`;
	return objs(s?.workouts).flatMap((w) => {
		if (!isDay(w.d) || w.id === undefined) return [];
		const [start, end] = [num(w.start), num(w.end)];
		const id = String(w.id).slice(0, 80);
		const date = w.d.slice(0, 10);
		const workout = {
			id,
			name: typeof w.name === 'string' ? w.name : null,
			date,
			durationMin: start && end && end > start ? Math.round((end - start) / 60_000) : null,
			unit: s?.unit === 'lb' ? 'lb' : 'kg',
			exercises: objs(w.entries).map((e) => ({ id: String(e.id).slice(0, 40), name: name(String(e.id)), sets: objs(e.sets).filter(wasDone).map(toSet) })),
			records: (Array.isArray(w.prs) ? w.prs : []).map((x) => ({ id: String(x).slice(0, 40) }))
		};
		return [{ id, date, event: { type: 'workout.finished', data: { workout } } }];
	});
}

/** Las carreras guardadas como actividad (también las que openGym lee de Salud) */
export function toRuns(state: unknown): { id: string; date: string; km: number | null; minutes: number }[] {
	return Object.entries(obj(obj(state)?.activities) ?? {}).flatMap(([id, v]) => {
		const a = obj(v);
		const min = num(a?.min);
		if (!a || a.sport !== 'run' || !isDay(a.d) || !min || min < 1) return [];
		return [{ id: id.slice(0, 80), date: a.d.slice(0, 10), km: num(a.km) || null, minutes: Math.round(min) }];
	});
}

/** Su plan semanal en openGym, lunes primero, y los nombres de sus rutinas. null si no usa días de la semana */
export function toWeek(state: unknown): { week: string[]; routines: string[] } | null {
	const s = obj(state);
	const names = new Map(objs(s?.routines).map((r) => [String(r.id), typeof r.name === 'string' ? r.name.trim() : '']));
	const w = obj(s?.week);
	if (!names.size) return null;
	const day = (i: number) => {
		const v = w?.[String((i + 1) % 7)]; // openGym cuenta desde el domingo
		return (Array.isArray(v) ? v : [v]).map((id) => names.get(String(id)) ?? '').filter(Boolean).join(' + ');
	};
	return { week: Array.from({ length: 7 }, (_, i) => day(i)), routines: [...names.values()].filter(Boolean) };
}

/** Los días en que openGym tiene puesta otra rutina que el dashboard */
export const weekDiff = (mine: string[], theirs: string[]): { day: number; mine: string; theirs: string }[] =>
	mine.flatMap((m, day) => ((m || theirs[day]) && !(m && theirs[day] && sameRoutine(m, theirs[day])) ? [{ day, mine: m, theirs: theirs[day] }] : []));
