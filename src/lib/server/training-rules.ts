// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Los entrenos de fuerza que manda openGym, leídos y resumidos. Sin base de datos ni red.
export type SetRow = { weight?: number; reps?: number; seconds?: number; minutes?: number; km?: number; /** Por lados: el peso por repeticiones de los dos */ total?: number };
export type Exercise = { id: string; name: string; sets: SetRow[] };
export type Workout = { id: string; date: string; name: string; minutes: number | null; unit: string; exercises: Exercise[]; records: string[] };

const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const s = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const list = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object').slice(0, max) : []);

function toSet(x: Record<string, unknown>): SetRow {
	// Por lados (mancuerna a una mano): cuenta el que más pesa
	const sides = x.sides as { left?: Record<string, unknown>; right?: Record<string, unknown> } | undefined;
	if (sides?.left && sides.right) {
		const [l, r] = [toSet(sides.left), toSet(sides.right)];
		const total = [l, r].reduce((t, z) => t + (z.weight ?? 0) * (z.reps ?? 0), 0);
		return { ...((r.weight ?? 0) > (l.weight ?? 0) ? r : l), ...(total ? { total } : {}) };
	}
	const o: SetRow = { weight: n(x.weight), reps: n(x.reps), seconds: n(x.seconds), minutes: n(x.minutes), km: n(x.distanceKm) };
	return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as SetRow;
}

/** El `data.workout` de «Workout finished». null si no trae lo mínimo. Las series de calentamiento no cuentan. */
export function parseWorkout(b: unknown): Workout | null {
	const w = (b as { data?: { workout?: Record<string, unknown> } } | null)?.data?.workout;
	const id = s(w?.id, 80);
	const date = s(w?.date, 10);
	if (!w || !id || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
	const exercises = list(w.exercises, 60)
		.map((e) => ({ id: s(e.id, 40) || s(e.name, 80), name: s(e.name, 80) || 'Ejercicio', sets: list(e.sets, 50).filter((x) => x.warmup !== true).map(toSet) }))
		.filter((e) => e.sets.length);
	return { id, date, name: s(w.name, 80) || 'Entreno', minutes: n(w.durationMin) || null, unit: w.unit === 'lb' ? 'lb' : 'kg', exercises, records: list(w.records, 60).map((r) => s(r.id, 40)).filter(Boolean) };
}

/** ¿Es el hábito del gym? El que va con openGym (menos correr) o, si no, por el nombre */
export const isGym = (h: { name: string; source: string; source_ref: string | null }) => (h.source === 'opengym' && h.source_ref !== 'cardio') || /\b(gym|gimnasio|fuerza|pesas)\b/i.test(h.name);

const fmt = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** La mejor serie: la de más peso y, a igualdad, más repeticiones */
export const topSet = (sets: SetRow[]): SetRow => [...sets].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0) || (b.reps ?? 0) - (a.reps ?? 0))[0] ?? {};

/** «3 × 8 · 60 kg», «4 series, la mejor 60 kg × 8», «3 × 45 s», «20 min · 3 km» */
export function describe(e: Exercise, unit: string): string {
	const k = e.sets.length;
	const top = topSet(e.sets);
	const all = (key: keyof SetRow) => e.sets.every((x) => x[key] === e.sets[0][key]);
	if (e.sets.some((x) => x.minutes || x.km)) {
		const min = e.sets.reduce((t, x) => t + (x.minutes ?? 0), 0);
		const km = e.sets.reduce((t, x) => t + (x.km ?? 0), 0);
		return [min ? `${fmt(min)} min` : '', km ? `${fmt(km)} km` : ''].filter(Boolean).join(' · ');
	}
	if (top.reps === undefined) return top.seconds ? (all('seconds') ? `${k} × ${fmt(top.seconds)} s` : `${k} series, hasta ${fmt(Math.max(...e.sets.map((x) => x.seconds ?? 0)))} s`) : `${k} ${k === 1 ? 'serie' : 'series'}`;
	const load = top.weight ? `${fmt(top.weight)} ${unit}` : '';
	if (all('reps') && all('weight')) return `${k} × ${top.reps}${load ? ` · ${load}` : ''}`;
	return `${k} series, la mejor ${load ? `${load} × ${top.reps}` : `de ${top.reps}`}`;
}

/** Cuánto ha cambiado la mejor serie desde la última vez: «+2,5 kg», «+1 rep.» o null */
export function change(now: Exercise, before: Exercise | undefined, unit: string): { text: string; up: boolean } | null {
	if (!before) return null;
	const [a, b] = [topSet(now.sets), topSet(before.sets)];
	const kg = (a.weight ?? 0) - (b.weight ?? 0);
	const reps = (a.reps ?? 0) - (b.reps ?? 0);
	const sign = (v: number) => `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
	if (Math.abs(kg) > 1e-6) return { text: `${sign(kg)} ${unit}`, up: kg > 0 };
	return reps ? { text: `${sign(reps)} rep.`, up: reps > 0 } : null;
}
