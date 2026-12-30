// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Datos de Salud del iPhone (pasos y sueño) que manda un atajo a POST /api/v1/health.
// Se apuntan en los hábitos enlazados a «Salud del iPhone» (source = 'health', source_ref =
// 'steps' | 'sleep'). Cada envío sustituye el valor del día, así que el atajo se puede
// ejecutar las veces que haga falta.
import { getLog, listHabits, setLog, type Habit } from './habits';
import { deleteSetting, getSetting, setSetting } from './db';
import { guessMinutes, guessNight, nightDay, parseGuess } from './sleep-rules';
import { addDays, formatDuration, localParts, localToDate } from '#lib/time.ts';

export type HealthMetric = 'steps' | 'sleep';
export const HEALTH_METRICS: { id: HealthMetric; label: string; kind: 'count' | 'time'; unit: string; goal: number }[] = [
	{ id: 'steps', label: 'Pasos', kind: 'count', unit: 'pasos', goal: 8000 },
	{ id: 'sleep', label: 'Sueño', kind: 'time', unit: 'min', goal: 450 }
];

/** «8432», «8.432», «8 432», «7,5» o un número → número (o null) */
export function num(v: unknown): number | null {
	if (typeof v === 'number') return Number.isFinite(v) ? v : null;
	if (typeof v !== 'string') return null;
	let s = v.trim().replace(/\s/g, '').replace(/(pasos|steps|count|min|h)$/i, '');
	if (!s) return null;
	if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 8.432 = ocho mil
	else if (/^\d{1,3}(,\d{3})+$/.test(s)) s = s.replace(/,/g, ''); // 8,432 (iPhone en inglés)
	else s = s.replace(',', '.');
	if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
	const n = Number(s);
	return Number.isFinite(n) ? n : null;
}

/** Fecha de un atajo: ISO 8601 (con o sin zona), «2026-10-18 07:12» o «18/10/2026, 7:12» (hora de aquí). */
export function parseWhen(v: string): Date | null {
	const s = v.trim();
	let m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(s);
	if (m) {
		if (m[7]) {
			const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] ?? '00'}${m[7].length === 5 ? m[7].slice(0, 3) + ':' + m[7].slice(3) : m[7]}`);
			return Number.isNaN(d.getTime()) ? null : d;
		}
		return new Date(localToDate(`${m[1]}-${m[2]}-${m[3]}`, `${m[4].padStart(2, '0')}:${m[5]}`).getTime() + Number(m[6] ?? 0) * 1000);
	}
	m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s);
	if (m) {
		const y = m[3].length === 2 ? `20${m[3]}` : m[3];
		const iso = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
		return new Date(localToDate(iso, `${m[4].padStart(2, '0')}:${m[5]}`).getTime() + Number(m[6] ?? 0) * 1000);
	}
	const d = new Date(s);
	return Number.isNaN(d.getTime()) ? null : d;
}

type Stage = 'asleep' | 'inbed' | 'awake';
/** Valor de una muestra de «Análisis del sueño», en español o inglés, o el número de HealthKit */
export function stageOf(v: string): Stage {
	const s = v.trim().toLowerCase();
	if (s === '0' || /cama|in ?bed/.test(s)) return 'inbed';
	if (s === '2' || /despiert|awake/.test(s)) return 'awake';
	return 'asleep'; // dormido, básico/núcleo, profundo, REM, asleep, core, deep…
}

type Interval = [number, number];
const union = (list: Interval[]): Interval[] => {
	const out: Interval[] = [];
	for (const [a, b] of [...list].sort((x, y) => x[0] - y[0])) {
		const last = out[out.length - 1];
		if (last && a <= last[1]) last[1] = Math.max(last[1], b);
		else out.push([a, b]);
	}
	return out;
};
const total = (list: Interval[]) => list.reduce((s, [a, b]) => s + (b - a), 0);

export type SleepResult = { date: string; minutes: number; from: string; to: string; source: 'stages' | 'inbed' } | null;

/**
 * Muestras de sueño → minutos dormidos de una noche. Cada muestra: «inicio;fin;valor» (una por
 * línea) o {start, end, value}. Se juntan las que se solapan (iPhone y reloj apuntan lo mismo),
 * no cuentan los ratos despierto y, si solo hay «En cama», se usa eso. La noche es la que
 * termina el día `date` (por defecto, el de la última muestra): de las 18:00 del día anterior a
 * las 18:00 de ese día.
 */
type SleepRow = { start: Date; end: Date; stage: Stage };

function parseSleepRows(raw: unknown): SleepRow[] {
	const rows: SleepRow[] = [];
	const push = (start: unknown, end: unknown, value: unknown) => {
		const a = typeof start === 'string' ? parseWhen(start) : null;
		const b = typeof end === 'string' ? parseWhen(end) : null;
		if (!a || !b || b <= a || b.getTime() - a.getTime() > 20 * 3600_000) return;
		rows.push({ start: a, end: b, stage: stageOf(String(value ?? '')) });
	};
	if (typeof raw === 'string') {
		for (const line of raw.split(/\r?\n/)) {
			const parts = line.split(/[;|\t]/).map((p) => p.trim());
			if (parts.length >= 2) push(parts[0], parts[1], parts.slice(2).join(' '));
		}
	} else if (Array.isArray(raw)) {
		for (const r of raw.slice(0, 20_000)) if (r && typeof r === 'object') push((r as any).start, (r as any).end, (r as any).value);
	}
	return rows;
}

/** La noche que termina el día `day`: de las 18:00 del día anterior a las 18:00 de ese día. */
function nightOf(rows: SleepRow[], day: string): SleepResult {
	const winFrom = localToDate(addDays(day, -1), '18:00').getTime();
	const winTo = localToDate(day, '18:00').getTime();
	const clip = (r: { start: Date; end: Date }): Interval | null => {
		const a = Math.max(r.start.getTime(), winFrom);
		const b = Math.min(r.end.getTime(), winTo);
		return b > a ? [a, b] : null;
	};
	const pick = (stage: Stage) => union(rows.filter((r) => r.stage === stage).map(clip).filter((x): x is Interval => !!x));
	let asleep = pick('asleep');
	let source: 'stages' | 'inbed' = 'stages';
	if (!asleep.length) {
		// Sin reloj ni fases: lo que diga «En cama», quitando lo que estuvo despierto
		const awake = pick('awake');
		asleep = pick('inbed').flatMap(([a, b]) => {
			let parts: Interval[] = [[a, b]];
			for (const [wa, wb] of awake)
				parts = parts.flatMap(([pa, pb]) => (wb <= pa || wa >= pb ? [[pa, pb] as Interval] : ([[pa, wa], [wb, pb]] as Interval[]).filter(([x, y]) => y > x)));
			return parts;
		});
		source = 'inbed';
	}
	if (!asleep.length) return null;
	const fmt = (t: number) => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Madrid' });
	return { date: day, minutes: Math.round(total(asleep) / 60_000), from: fmt(asleep[0][0]), to: fmt(asleep[asleep.length - 1][1]), source };
}

/**
 * Muestras de sueño → minutos dormidos por noche. Cada muestra: «inicio;fin;valor» (una por
 * línea) o {start, end, value}. Se juntan las que se solapan (iPhone y reloj apuntan lo mismo),
 * no cuentan los ratos despierto y, si solo hay «En cama», se usa eso.
 * - Con `date`: solo esa noche.
 * - Si las muestras abarcan más de día y medio (un histórico): todas las noches, menos la más
 *   antigua, que suele llegar cortada por el filtro del atajo.
 * - Si no: la noche de la última muestra.
 */
export function sleepNights(raw: unknown, date?: string): SleepResult[] {
	const rows = parseSleepRows(raw);
	if (!rows.length) return [];
	if (date) return [nightOf(rows, date)].filter(Boolean);
	const real = rows.filter((r) => r.stage !== 'awake');
	if (!real.length) return [];
	const first = Math.min(...rows.map((r) => r.start.getTime()));
	const last = Math.max(...real.map((r) => r.end.getTime()));
	if (last - first <= 36 * 3600_000) return [nightOf(rows, nightDay(new Date(last)))].filter(Boolean);
	const days = [...new Set(real.map((r) => nightDay(r.end)))].sort();
	return days
		.slice(1)
		.map((d) => nightOf(rows, d))
		.filter(Boolean);
}

/** Compatibilidad: una sola noche */
export function sleepFromSamples(raw: unknown, date?: string): SleepResult {
	const n = sleepNights(raw, date);
	return n.length ? n[n.length - 1] : null;
}

/**
 * Pasos de varios días: una línea por día, «fecha;pasos» (la fecha puede llevar hora: cuenta
 * el día). Es lo que sale de «Find Health Samples» de pasos agrupado por día.
 */
export function stepsByDay(raw: string): { date: string; value: number }[] {
	const byDay = new Map<string, number>();
	for (const line of raw.split(/\r?\n/)) {
		const [d, v] = line.split(/[;|\t]/).map((x) => x?.trim());
		if (!d || v === undefined) continue;
		const day = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : (() => {
			const t = parseWhen(d);
			return t ? localParts(t).date : null;
		})();
		const n = num(v);
		if (!day || n === null || n < 0 || n >= 300_000) continue;
		byDay.set(day, Math.max(byDay.get(day) ?? 0, Math.round(n)));
	}
	return [...byDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
}

export type HealthInput = Record<string, unknown>;
export type HealthOut = {
	ok: true;
	message: string;
	saved: { habit: string; date: string; value: number }[];
	steps?: { date: string; value: number };
	sleep?: { date: string; minutes: number; from?: string; to?: string };
	/** Con histórico: todos los días que se han apuntado */
	steps_days?: { date: string; value: number }[];
	sleep_nights?: { date: string; minutes: number; from?: string; to?: string }[];
	warnings: string[];
};

const linked = (metric: HealthMetric): Habit[] => listHabits().filter((h) => h.source === 'health' && h.source_ref === metric);

/** Lo que manda el atajo: { steps, sleep | sleep_minutes | sleep_hours, date?, sleep_date? } */
export function ingestHealth(b: HealthInput): HealthOut {
	const today = localParts().date;
	const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
	const date = isDay(b.date) ? b.date : today;
	const out: HealthOut = { ok: true, message: '', saved: [], warnings: [] };
	const save = (metric: HealthMetric, day: string, value: number) => {
		const habits = linked(metric);
		if (!habits.length)
			out.warnings.push(`No hay ningún hábito enlazado a ${metric === 'steps' ? 'los pasos' : 'el sueño'}: créalo en Ajustes › Hábitos con «Se marca solo con: Salud del iPhone».`);
		for (const h of habits) {
			// Los pasos de un día solo suben: si llega menos de lo que ya había (el iPhone bloqueado no
			// deja leer Salud y el atajo manda 0, por ejemplo), se queda lo anterior. force: true lo pisa.
			const before = metric === 'steps' ? getLog(h.id, day) : null;
			if (before !== null && before > value && b.force !== true) {
				out.warnings.push(`Ya tenía ${Math.round(before)} pasos el ${day}; no lo bajo a ${value}.`);
				continue;
			}
			setLog(h.id, day, value);
			out.saved.push({ habit: h.name, date: day, value });
		}
	};

	// Pasos: un número (los de hoy) o un histórico, una línea por día «fecha;pasos»
	const quiet = (fn: () => void) => {
		const w = out.warnings.length;
		fn();
		// En un histórico, un día que ya tenía más pasos no es un aviso
		out.warnings.splice(w, out.warnings.length - w, ...out.warnings.slice(w).filter((x) => !x.startsWith('Ya tenía')));
	};
	if (typeof b.steps === 'string' && /[;\n|\t]/.test(b.steps)) {
		const days = stepsByDay(b.steps);
		if (!days.length) out.warnings.push('No entiendo los pasos que has mandado (una línea por día: fecha;pasos).');
		const done: { date: string; value: number }[] = [];
		quiet(() => {
			for (const d of days) {
				const n = out.saved.length;
				save('steps', d.date, d.value);
				if (out.saved.length > n) done.push(d);
			}
		});
		if (days.length) out.steps_days = done;
		const t = done.find((d) => d.date === today);
		if (t) out.steps = t;
	} else {
		const steps = num(b.steps);
		if (b.steps !== undefined && b.steps !== '' && steps === null) out.warnings.push('No entiendo el número de pasos.');
		if (steps !== null && steps >= 0 && steps < 300_000) {
			const n = out.saved.length;
			save('steps', date, Math.round(steps));
			if (out.saved.length > n) out.steps = { date, value: Math.round(steps) };
		}
	}

	// Sueño: las muestras (mejor) o los minutos u horas ya calculados
	const sleepDay = isDay(b.sleep_date) ? b.sleep_date : isDay(b.date) ? b.date : undefined;
	let sleepMin: number | null = null;
	let sleepInfo: SleepResult = null;
	if (b.sleep !== undefined && b.sleep !== '' && b.sleep !== null && !(Array.isArray(b.sleep) && !b.sleep.length)) {
		const nights = sleepNights(b.sleep, sleepDay).filter((n): n is NonNullable<SleepResult> => !!n && n.minutes > 0 && n.minutes <= 20 * 60);
		if (!nights.length) out.warnings.push('No he encontrado horas de sueño en las muestras que has mandado.');
		else if (nights.length > 1) {
			out.sleep_nights = nights.map((n) => ({ date: n.date, minutes: n.minutes, from: n.from, to: n.to }));
			for (const n of nights) save('sleep', n.date, n.minutes);
			const last = nights[nights.length - 1];
			out.sleep = { date: last.date, minutes: last.minutes, from: last.from, to: last.to };
		} else {
			sleepInfo = nights[0];
			sleepMin = sleepInfo.minutes;
		}
	} else if (b.sleep === '' || (Array.isArray(b.sleep) && !b.sleep.length)) {
		out.warnings.push('No me ha llegado ninguna muestra de sueño (¿el iPhone estaba bloqueado? Salud no deja leer los datos con el móvil bloqueado).');
	} else if (num(b.sleep_minutes) !== null) sleepMin = num(b.sleep_minutes);
	else if (num(b.sleep_hours) !== null) sleepMin = num(b.sleep_hours)! * 60;
	if (sleepMin !== null && sleepMin > 0 && sleepMin <= 20 * 60) {
		const day = sleepInfo?.date ?? sleepDay ?? today;
		out.sleep = { date: day, minutes: Math.round(sleepMin), ...(sleepInfo ? { from: sleepInfo.from, to: sleepInfo.to } : {}) };
		save('sleep', day, Math.round(sleepMin));
	}

	if (!out.steps && !out.sleep && !out.steps_days && !out.warnings.length) out.warnings.push('No me has mandado ni pasos (steps) ni sueño (sleep).');
	const bits: string[] = [];
	if (out.steps_days) bits.push(`pasos de ${out.steps_days.length} ${out.steps_days.length === 1 ? 'día' : 'días'}`);
	else if (out.steps) bits.push(`${out.steps.value} pasos`);
	if (out.sleep_nights) {
		const avg = Math.round(out.sleep_nights.reduce((s, n) => s + n.minutes, 0) / out.sleep_nights.length);
		bits.push(`sueño de ${out.sleep_nights.length} noches (media ${formatDuration(avg)})`);
	} else if (out.sleep) bits.push(`${formatDuration(out.sleep.minutes)} de sueño${out.sleep.from ? ` (${out.sleep.from}–${out.sleep.to})` : ''}`);
	out.message = bits.length ? `Apuntado: ${bits.join(' y ')}.${out.warnings.length ? ' ' + out.warnings.join(' ') : ''}` : out.warnings.join(' ');
	return out;
}

const GUESS = 'sleep.guess';

/** Acaba de lanzar el atajo de la llamada: se va a dormir hasta la alarma. Si lo lanza otra vez, vale la última. */
export function goingToSleep(alarmAt: number) {
	applySleepGuess();
	const g = guessNight(Date.now(), alarmAt);
	if (g) setSetting(GUESS, JSON.stringify(g));
}

/** Ha quitado la llamada antes de que sonara: esa noche ya no se sabe */
export const forgetSleepGuess = () => deleteSetting(GUESS);

/** Ya ha sonado la alarma: se apunta la noche, salvo que ya haya un dato. Si luego llega el del reloj, lo sustituye. */
export function applySleepGuess() {
	const raw = getSetting(GUESS);
	if (!raw) return;
	const g = parseGuess(raw);
	if (g && g.to > Date.now()) return;
	deleteSetting(GUESS);
	if (!g) return;
	const day = nightDay(new Date(g.to));
	for (const h of linked('sleep')) if (getLog(h.id, day) === null) setLog(h.id, day, guessMinutes(g), true);
}
