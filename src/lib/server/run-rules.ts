// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El plan para correr una media maratón, sin base de datos ni red: qué toca cada semana, cuándo se
// llega y qué hacer si una semana falla. Aparte para poder probarlo (run-rules.test.ts).
// Se guía por el esfuerzo (poder hablar), nunca por el ritmo ni con pruebas al máximo.
//
// - De cero a 30 minutos seguidos: el Couch to 5K del NHS (9 semanas, tres días por semana),
//   con más descanso andando la primera semana.
// - Después, por distancia. Lo que más se asocia a lesionarse es alargar de golpe una salida: más de
//   un 10 % sobre la más larga de los 30 días anteriores (Garmin-RUNSAFE, BJSM 2025, 5.200 corredores).
//   Por eso la tirada larga crece como mucho un 10 % y una de cada cuatro semanas baja.
// - El plan no se comprime nunca: si la carrera cae antes, se avisa. Si sobra tiempo, se mantiene.
import { addDays, daysBetween, weekdayOf } from '../time.ts';

export type Phase = 'cero' | 'base' | 'diez' | 'media' | 'afinar';
export const PHASES: Record<Phase, string> = {
	cero: 'Empezar a correr',
	base: 'Hasta los 5 km',
	diez: 'De 5 a 10 km',
	media: 'De 10 km a la media',
	afinar: 'Descargar y correr'
};

/** `run` y `walk` en minutos; el último tramo no lleva descanso detrás */
export type Step = { run: number; walk?: number; times?: number };
export type Session = {
	kind: 'intervalos' | 'seguido' | 'suave' | 'larga' | 'carrera';
	/** Con tramos va por tiempo; si no, por distancia */
	steps?: Step[];
	km: number;
};
export type Unit = { id: string; phase: Phase; sessions: [Session, Session, Session]; goal?: string };

/** Mientras no haya carreras apuntadas con tiempo y distancia: minutos por km */
export const DEFAULT_PACE = 7.5;
const HALF = 21.1;
const half = (n: number) => Math.round(n * 2) / 2;

export const runMinutes = (s: Session) => (s.steps ?? []).reduce((n, x) => n + x.run * (x.times ?? 1), 0);

const timed = (...steps: Step[]): Session => {
	const s: Session = { kind: steps.length === 1 && !steps[0].walk ? 'seguido' : 'intervalos', steps, km: 0 };
	return { ...s, km: Math.round((runMinutes(s) / DEFAULT_PACE) * 10) / 10 };
};
const same = (s: Session): Unit['sessions'] => [s, s, s];

// El plan del NHS; la primera semana, con 2 min andando en vez de 1,5. Cada salida lleva además 5 min andando antes y después.
const NHS: Unit['sessions'][] = [
	same(timed({ run: 1, walk: 2, times: 8 })),
	same(timed({ run: 1.5, walk: 2, times: 5 }, { run: 1.5 })),
	same(timed({ run: 1.5, walk: 1.5 }, { run: 3, walk: 3 }, { run: 1.5, walk: 1.5 }, { run: 3 })),
	same(timed({ run: 3, walk: 1.5 }, { run: 5, walk: 2.5 }, { run: 3, walk: 1.5 }, { run: 5 })),
	[timed({ run: 5, walk: 3, times: 2 }, { run: 5 }), timed({ run: 8, walk: 5 }, { run: 8 }), timed({ run: 20 })],
	[timed({ run: 5, walk: 3 }, { run: 8, walk: 3 }, { run: 5 }), timed({ run: 10, walk: 3 }, { run: 10 }), timed({ run: 25 })],
	same(timed({ run: 25 })),
	same(timed({ run: 28 })),
	same(timed({ run: 30 }))
];

/** Una semana por distancia: dos salidas suaves (de 3 a 8 km) y la larga */
function byDistance(id: string, phase: Phase, long: number, goal?: string): Unit {
	const easy = (f: number): Session => ({ kind: 'suave', km: Math.min(8, Math.max(3, half(long * f))) });
	return { id, phase, sessions: [easy(0.45), easy(0.55), { kind: 'larga', km: long }], ...(goal ? { goal } : {}) };
}

/** Todas las semanas del plan, en orden y sin repetir ninguna */
export const UNITS: Unit[] = (() => {
	const out: Unit[] = NHS.map((sessions, i) => ({ id: `c${i + 1}`, phase: 'cero', sessions, ...(i === 8 ? { goal: '30 minutos seguidos' } : {}) }));
	out.push(byDistance('k1', 'base', 4.5), byDistance('k2', 'base', 5, '5 km'));
	let long = 5;
	let n = 0;
	for (const peak of [10, 18])
		while (long < peak) {
			const phase = peak === 10 ? 'diez' : 'media';
			// Tres semanas subiendo y una de descarga
			if (++n % 4 === 0) {
				out.push(byDistance(`d${n}`, phase, half(long * 0.75)));
				continue;
			}
			long = Math.min(peak, Math.max(long + 0.5, Math.floor(long * 1.1 * 2 + 1e-9) / 2));
			out.push(byDistance(`k${n + 2}`, phase, long, long === 10 ? '10 km' : undefined));
		}
	out.push(byDistance('t1', 'afinar', 12));
	out.push({ id: 'meta', phase: 'afinar', goal: 'Media maratón', sessions: [{ kind: 'suave', km: 5 }, { kind: 'suave', km: 3 }, { kind: 'carrera', km: HALF }] });
	return out;
})();

const indexOf = (id: string) => UNITS.findIndex((u) => u.id === id);
const TEN = UNITS.findIndex((u) => u.goal === '10 km');
const TAPER = indexOf('t1');

export type Level = 'cero' | '5k' | '10k';
const START: Record<Level, number> = { cero: 0, '5k': UNITS.findIndex((u) => u.goal === '5 km'), '10k': TEN };

/**
 * Una semana puesta en el calendario. `extra`: no avanza. «probar» es la primera si no empieza en lunes,
 * «repetir» y «mantener» se corren igual y en «pausa» no se corre (ni cuenta como fallo).
 */
export type PlanWeek = { monday: string; unit: string; extra?: 'probar' | 'repetir' | 'mantener' | 'pausa' };
export type RunConfig = {
	/** Primer día en que se puede correr. Si no es lunes, esa semana es de prueba y el plan cuenta desde la siguiente */
	start: string;
	level: Level;
	/** Tres días, 0 = lunes, en orden */
	days: [number, number, number];
	/** Cuál de ellos es el de la tirada larga */
	long: number;
	race: string | null;
	raceName: string;
};

export const mondayOf = (d: string) => addDays(d, -weekdayOf(d));

/** Semanas que hacen falta desde un nivel hasta correr la media, la de la carrera incluida */
export const weeksNeeded = (level: Level) => UNITS.length - START[level];

/** Pone en el calendario lo que queda desde la unidad `next`; si sobran semanas antes de la carrera, se mantiene */
function lay(from: string, next: number, race: string | null): PlanWeek[] {
	const spare = race ? Math.max(0, daysBetween(from, mondayOf(race)) / 7 + 1 - (UNITS.length - next)) : 0;
	// Las semanas de sobra van al llegar a 10 km (o ya, si se han pasado), siempre antes de afinar
	const hold = Math.min(TAPER, Math.max(TEN + 1, next));
	const out: PlanWeek[] = [];
	const push = (w: Omit<PlanWeek, 'monday'>) => out.push({ monday: addDays(from, out.length * 7), ...w });
	for (let i = next; i < UNITS.length; i++) {
		if (i === hold) for (let k = 0; k < spare; k++) push({ unit: UNITS[i - 1].id, extra: 'mantener' });
		push({ unit: UNITS[i].id });
	}
	return out;
}

export function buildPlan(c: RunConfig): PlanWeek[] {
	const monday = mondayOf(c.start);
	if (monday === c.start) return lay(monday, START[c.level], c.race);
	return [{ monday, unit: UNITS[START[c.level]].id, extra: 'probar' }, ...lay(addDays(monday, 7), START[c.level], c.race)];
}

/** Cambia la carrera sin tocar lo que ya ha pasado ni la semana en curso */
export function replan(weeks: PlanWeek[], race: string | null, today: string): PlanWeek[] {
	const kept = weeks.filter((w) => w.monday <= mondayOf(today));
	if (kept.length === weeks.length) return weeks;
	const last = kept[kept.length - 1];
	const start = weeks[kept.length];
	// Tras una pausa o la semana de prueba se sigue por la que ya estaba puesta; si no, por la siguiente
	const next = !last || last.extra === 'pausa' || last.extra === 'probar' ? indexOf(start.unit) : indexOf(last.unit) + 1;
	return [...kept, ...lay(start.monday, next, race)];
}

/** Repite la semana en curso la que viene; las semanas de mantener que sobren absorben el retraso */
export function repeatWeek(weeks: PlanWeek[], race: string | null, today: string): PlanWeek[] {
	const cur = weeks.find((w) => w.monday === mondayOf(today));
	if (!cur || cur.unit === 'meta' || cur.extra === 'probar' || cur.extra === 'pausa') return weeks;
	const kept = weeks.filter((w) => w.monday <= cur.monday);
	const again: PlanWeek = { monday: addDays(cur.monday, 7), unit: cur.unit, extra: 'repetir' };
	return [...kept, again, ...lay(addDays(cur.monday, 14), indexOf(cur.unit) + 1, race)];
}

/**
 * Volver de una pausa: las semanas de `from` a `restart` quedan paradas y se retoma por donde iba, una
 * semana atrás por cada una de más que hayas parado (la forma se pierde y las piernas también).
 */
export function resume(weeks: PlanWeek[], from: string, restart: string, race: string | null): PlanWeek[] {
	const gap = daysBetween(from, restart) / 7;
	const at = weeks.find((w) => w.monday === from);
	if (gap <= 0 || !at) return weeks;
	const stopped = Array.from({ length: gap }, (_, i): PlanWeek => ({ monday: addDays(from, i * 7), unit: at.unit, extra: 'pausa' }));
	return [...weeks.filter((w) => w.monday < from), ...stopped, ...lay(restart, Math.max(0, indexOf(at.unit) - (gap - 1)), race)];
}

/** Semanas que faltan para llegar a la carrera sin correr de más (0 = se llega) */
export const weeksShort = (weeks: PlanWeek[], race: string | null) =>
	race && weeks.length ? Math.max(0, daysBetween(mondayOf(race), weeks[weeks.length - 1].monday) / 7) : 0;

export function unitOf(w: PlanWeek): Unit {
	const u = UNITS[indexOf(w.unit)];
	return w.extra === 'mantener' ? { ...byDistance(u.id, u.phase, u.sessions[2].km) } : u;
}

/** El día de cada salida: las dos primeras, en orden; la tercera, en el día de la larga (o el de la carrera) */
export function sessionDates(w: PlanWeek, c: RunConfig): [string, string, string] {
	const [a, b] = c.days.filter((d) => d !== c.long);
	const race = w.unit === 'meta' && c.race && mondayOf(c.race) === w.monday ? c.race : null;
	return [addDays(w.monday, a), addDays(w.monday, b), race ?? addDays(w.monday, c.long)];
}

/** Minutos fuera de casa, con los 10 de andar antes y después */
export function totalMinutes(s: Session, pace = DEFAULT_PACE): number {
	const inside = s.steps ? s.steps.reduce((n, x) => n + (x.run + (x.walk ?? 0)) * (x.times ?? 1), 0) : s.km * pace;
	return Math.round(inside + (s.kind === 'carrera' ? 0 : 10));
}

const num = (n: number) => String(n).replace('.', ',');
/** «8 × 1 min», «25 min seguidos», «6,5 km» */
export function sessionTitle(s: Session): string {
	if (s.kind === 'carrera') return 'Media maratón';
	if (!s.steps) return `${num(s.km)} km`;
	if (s.kind === 'seguido') return `${s.steps[0].run} min seguidos`;
	const runs = s.steps.flatMap((x) => Array(x.times ?? 1).fill(x.run) as number[]);
	return runs.every((r) => r === runs[0]) ? `${runs.length} × ${num(runs[0])} min` : `${runs.map(num).join(' + ')} min`;
}

/** Los tramos, dichos: «Corre 1 min y anda 1,5 min, 7 veces» */
export function sessionSteps(s: Session): string[] {
	if (s.kind === 'carrera') return ['Sal más despacio de lo que te pida el cuerpo', 'Bebe y come andando o parado, nunca corriendo', 'Nada nuevo hoy: ni zapatillas ni comida'];
	const main = s.steps
		? s.steps.map((x) => `Corre ${num(x.run)} min${x.walk ? ` y anda ${num(x.walk)} min` : ''}${x.times ? `, ${x.times} veces` : ''}`)
		: [s.kind === 'larga' ? `Corre ${num(s.km)} km sin prisa; puedes andar un rato si lo necesitas` : `Corre ${num(s.km)} km a un ritmo con el que puedas hablar`];
	if (!s.steps && s.km >= 10) main.push('Lleva agua y algo de comer, y tómalo andando o parado');
	return ['Anda 5 min a paso ligero', ...main, 'Anda 5 min para bajar'];
}

// ---- Lo que has corrido ---------------------------------------------------------------------

export type Feel = 'facil' | 'bien' | 'dura' | 'molestias';
/** Una por día. Sin km ni minutos: solo consta que saliste (el hábito marcado a mano) */
export type Run = { date: string; km: number | null; minutes: number | null; feel: Feel | null };
/** Con la semana del plan y la salida a la que corresponde (0, 1 o 2; null = una de más) */
export type Placed<R extends Run = Run> = R & { monday: string; slot: number | null };

/** Tu ritmo: la mediana de las cinco últimas con tiempo y distancia; null si aún no hay tres */
export function paceOf(runs: Run[]): number | null {
	const p = runs
		.filter((r) => r.km && r.minutes && r.km >= 1)
		.sort((a, b) => b.date.localeCompare(a.date))
		.slice(0, 5)
		.map((r) => r.minutes! / r.km!)
		.filter((x) => x >= 3 && x <= 15)
		.sort((a, b) => a - b);
	return p.length < 3 ? null : p[Math.floor(p.length / 2)];
}

/** Reparte las carreras de una semana entre sus salidas: primero la de ese mismo día; el resto, en orden */
export function place<R extends Run>(runs: R[], monday: string, dates: string[]): Placed<R>[] {
	const own = runs.filter((r) => mondayOf(r.date) === monday).sort((a, b) => a.date.localeCompare(b.date));
	const exact = new Map(own.map((r) => [r.date, dates.indexOf(r.date)]));
	const free = [0, 1, 2].filter((i) => ![...exact.values()].includes(i));
	return own.map((r) => {
		const i = exact.get(r.date)!;
		return { ...r, monday, slot: i >= 0 ? i : (free.shift() ?? null) };
	});
}

export type Advice = { kind: 'molestias' | 'floja' | 'dura'; title: string; text: string };

/** Lo que conviene hacer según cómo van los últimos días. Una sola cosa, la más importante. */
export function adviceFor(runs: Placed[], weeks: PlanWeek[], today: string): Advice | null {
	const monday = mondayOf(today);
	const cur = weeks.find((w) => w.monday === monday);
	if (!cur || cur.extra === 'pausa') return null;
	const last = [...runs].sort((a, b) => b.date.localeCompare(a.date));
	if (last[0]?.feel === 'molestias' && daysBetween(last[0].date, today) <= 7)
		return { kind: 'molestias', title: 'Para hasta que no moleste', text: 'No corras con dolor. Descansa unos días y, al volver, repite esta semana. Si sigue al andar o no se va en una semana, que te lo mire un fisio o un médico.' };
	const prev = weeks.find((w) => w.monday === addDays(monday, -7));
	if (prev && prev.extra !== 'pausa' && prev.extra !== 'probar' && cur.extra !== 'repetir' && !runs.some((r) => r.monday === monday)) {
		const n = new Set(runs.filter((r) => r.monday === prev.monday).map((r) => r.slot)).size;
		if (n < 2)
			return { kind: 'floja', title: n ? 'La semana pasada solo salió una' : 'La semana pasada no salió ninguna', text: 'No pasa nada, pero no recuperes de golpe. Haz esta con calma y, si se te hace larga, repítela la que viene.' };
	}
	if (last.length >= 2 && last.slice(0, 2).every((r) => r.feel === 'dura' && daysBetween(r.date, today) <= 10))
		return { kind: 'dura', title: 'Dos seguidas duras', text: 'Baja el ritmo hasta poder hablar mientras corres. Si aun así cuesta, repite la semana.' };
	return null;
}

// ---- openGym --------------------------------------------------------------------------------

export type GymRun = { onlyRun: boolean; km: number | null; minutes: number | null };

const RUN_NAME = /\b(run|running|jog|jogging|sprint|correr|carrera|trote|footing|treadmill|cinta)\b/i;
// En su catálogo hay «run» que no lo son: bici, rueda, skipping, saltos…
const NOT_RUN = /\b(walk|walking|andar|caminar|bike|bicycle|bici|wheel|knee|feet|jump|hop|band|release|push|assault)\b/i;

/** Lo que dice TARS según cómo te has sentido */
export const FEEL_REPLY: Record<Feel, string> = {
	facil: 'Bien. La próxima, igual: que sea fácil es lo que toca.',
	bien: 'Perfecto, ese es el esfuerzo. Descansa mañana.',
	dura: 'Vale. La próxima, más despacio, hasta poder hablar. Si se repite, repite la semana.',
	molestias: 'Entonces para unos días. Con dolor no se corre; si no se va en una semana, fisio o médico.'
};

type Logged = { km: number | null; minutes: number | null };
/**
 * Dos avisos del mismo día (el reloj y openGym) son la misma carrera: se queda el más largo, con los
 * kilómetros de quien los tenga. null = lo que llega no añade nada.
 */
export function mergeRun(old: Logged | null, next: Logged): Logged | null {
	if (!old) return next;
	if ((old.minutes ?? 0) > (next.minutes ?? 0)) return old.km === null && next.km ? { km: next.km, minutes: old.minutes } : null;
	return { km: next.km ?? old.km, minutes: next.minutes ?? old.minutes };
}

/** Lo que haya de carrera en un entreno de openGym (el `data.workout` de su aviso); null si no hay nada */
export function parseGymRun(b: unknown): GymRun | null {
	const w = (b as { data?: { workout?: { exercises?: unknown; durationMin?: unknown } } } | null)?.data?.workout;
	if (!w || !Array.isArray(w.exercises)) return null;
	const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
	let km = 0;
	let minutes = 0;
	let runs = 0;
	let others = 0;
	for (const e of w.exercises as { name?: unknown; sets?: unknown }[]) {
		const sets = Array.isArray(e?.sets) ? (e.sets as Record<string, unknown>[]) : [];
		if (!sets.length) continue;
		const name = typeof e.name === 'string' ? e.name : '';
		if (!RUN_NAME.test(name) || NOT_RUN.test(name)) {
			others++;
			continue;
		}
		runs++;
		for (const s of sets) {
			minutes += n(s.minutes);
			km += n(s.distanceKm) || (n(s.speedKmh) * n(s.minutes)) / 60;
		}
	}
	if (!runs) return null;
	const total = minutes || (others ? 0 : n(w.durationMin));
	return { onlyRun: !others, km: km ? Math.round(km * 100) / 100 : null, minutes: total ? Math.round(total) : null };
}
