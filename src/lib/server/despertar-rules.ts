// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// A qué hora levantarse y qué hay ese día, en dos frases, para el atajo de las alarmas.
// Sin base de datos ni red (despertar-rules.test.ts); los datos los reúne despertar.ts.
import { addDays, DAY_NAMES, hhmmToMinutes, minutesToHHMM, weekdayOf } from '../time.ts';

/** `start` en HH:MM; null = todo el día o sin hora */
export type WakeItem = { title: string; start: string | null };
export type WakeInput = {
	date: string;
	today: string;
	/** Hora de entrada de cada día (lunes primero, '' = sin poner), y lo que necesitas antes de trabajar y de una sesión */
	work: string[];
	before: number;
	prep: number;
	/** Por qué no se trabaja: «festivo», «vacaciones»… */
	off: string | null;
	/** A qué hora sueles poner la alarma ese día de la semana cuando te quedas en casa */
	usual: string | null;
	/** Sesiones reservadas de tus hábitos (gym, correr) */
	sessions: { title: string; start: string }[];
	/** Tu calendario, sin sesiones ni traslados. null = no se ha podido leer */
	events: WakeItem[] | null;
	/** Lo del calendario del trabajo: cuenta para la hora, pero no se enseña */
	workEvents: string[];
	/** Traslados de ese día. null = no se han podido leer; undefined = no los usas */
	trips: { to: string; leave: string }[] | null | undefined;
	exams: WakeItem[];
	due: string[];
	todos: WakeItem[];
};
export type WakeSuggestion = { time: string; summary: string; reason: string };

const NOON = 12 * 60;
/** Lo que empieza antes de las 3:00 es de la noche anterior */
const NIGHT = 3 * 60;
const FREE_DAY = '09:00';
/** Lo que empieza antes de esta hora ya dice a qué hora levantarse: la costumbre no pinta nada */
const EARLY = 10 * 60;
const MAX_ITEMS = 4;

const say = (hm: string) => hm.replace(/^0/, '');
const at = (hm: string) => `a ${/^0?1:/.test(hm) ? 'la' : 'las'} ${say(hm)}`;
const short = (s: string) => (s.length > 45 ? `${s.slice(0, 44).trimEnd()}…` : s);
const list = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : (xs[0] ?? ''));
const plural = (wd: number) => DAY_NAMES[wd].toLowerCase().replace(/([^s])$/, '$1s');

function easter(y: number): string {
	const a = y % 19, b = Math.floor(y / 100), c = y % 100;
	const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
	const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
	const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
	return `${y}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

/** Festivos de fecha fija de España y de la Comunidad de Madrid, y Jueves y Viernes Santo. Los locales y los trasladados, no. */
export function isHoliday(date: string): boolean {
	if (['01-01', '01-06', '05-01', '05-02', '08-15', '10-12', '11-01', '12-06', '12-08', '12-25'].includes(date.slice(5))) return true;
	const e = easter(Number(date.slice(0, 4)));
	return date === addDays(e, -2) || date === addDays(e, -3);
}

/** Un evento tuyo de todo el día que dice que no trabajas */
export function dayOff(titles: string[]): string | null {
	for (const t of titles) {
		const m = /^\s*(festivo|vacaciones|d[ií]a libre|libro|puente)\b(?!\s+de\s+[A-ZÁÉÍÓÚÑ])/iu.exec(t);
		if (m) return /^vac/i.test(m[1]) ? 'vacaciones' : /^fest/i.test(m[1]) ? 'festivo' : 'día libre';
	}
	return null;
}

/** La hora del medio de las últimas alarmas; con menos de dos no hay costumbre */
export function usualTime(times: string[]): string | null {
	if (times.length < 2) return null;
	return [...times].sort()[Math.floor((times.length - 1) / 2)];
}

const morningTrips = (i: WakeInput) => (i.trips ?? []).filter((t) => hhmmToMinutes(t.leave) >= NIGHT && hhmmToMinutes(t.leave) < NOON);
/** Con la misma hora manda lo primero: la sesión antes que el trabajo */
const first = (c: { min: number; why: string }[]) => c.reduce((a, b) => (b.min < a.min ? b : a));

function pick(i: WakeInput): { min: number; why: string } {
	const wd = weekdayOf(i.date);
	const work = i.off ? '' : i.work[wd];
	const c: { min: number; why: string }[] = [];
	// Con algo temprano, un traslado o la hora de entrada, eso manda aunque suelas madrugar más
	let firm = !!work;
	const add = (hm: string, lead: number, why: string) => {
		const m = hhmmToMinutes(hm);
		if (m < NIGHT || m >= NOON) return;
		c.push({ min: m - lead, why });
		if (m < EARLY) firm = true;
	};
	for (const s of i.sessions) add(s.start, i.prep, `tienes ${short(s.title)} ${at(s.start)}`);
	if (morningTrips(i).length) firm = true;
	for (const t of morningTrips(i)) add(t.leave, i.before, `sales hacia ${short(t.to)} ${at(t.leave)}`);
	for (const e of [...i.exams, ...(i.events ?? [])]) if (e.start) add(e.start, i.before, `tienes ${short(e.title)} ${at(e.start)}`);
	if (!i.off) for (const s of i.workEvents) add(s, i.before, `tienes algo del trabajo ${at(s)}`);
	if (work) c.push({ min: hhmmToMinutes(work) - i.before, why: `entras a trabajar ${at(work)}` });
	else if (firm) return first(c);
	else if (i.usual && !i.off) c.push({ min: hhmmToMinutes(i.usual), why: `es la hora que sueles poner los ${plural(wd)}` });
	else {
		const known = i.work.filter(Boolean).sort();
		// Entre semana sin hora puesta: mejor pronto que tarde
		if (wd < 5 && !i.off && known.length) c.push({ min: hhmmToMinutes(known[0]) - i.before, why: `no sé a qué hora entras los ${plural(wd)} y cuento con las ${say(known[0])}` });
		else c.push({ min: hhmmToMinutes(FREE_DAY), why: 'no tienes nada antes' });
	}
	return first(c);
}

/** Si te quedas en casa o sales, y cómo lo sé: solo en días de trabajo, que es cuando cambia la hora */
function whereabouts(i: WakeInput): string {
	if (i.trips === null) return ' No he podido mirar los traslados: si sales de casa, ponla antes.';
	if (!i.trips || i.off || weekdayOf(i.date) > 4 || morningTrips(i).length) return '';
	return ' Sin traslados por la mañana, cuento con que estás en casa.';
}

function summaryOf(i: WakeInput): string {
	const wd = weekdayOf(i.date);
	const work = i.off ? '' : i.work[wd];
	const all: { rank: number; start: string | null; text: string }[] = [];
	const add = (rank: number, start: string | null, title: string) => all.push({ rank, start, text: `${short(title)}${start ? ` ${at(start)}` : ''}` });
	for (const e of i.exams) add(0, e.start, /examen/i.test(e.title) ? e.title : `examen de ${e.title}`);
	for (const s of i.sessions) add(1, s.start, s.title);
	if (work) add(1, work, 'trabajo');
	for (const t of i.trips ?? []) add(1, t.leave, `salir hacia ${t.to}`);
	for (const d of i.due) add(1, null, `entrega de ${d}`);
	for (const e of i.events ?? []) add(e.start ? 2 : 3, e.start, e.title);
	for (const t of i.todos) add(4, t.start, t.title);
	const shown = all
		.map((x, n) => ({ ...x, n }))
		.sort((a, b) => a.rank - b.rank || (a.start ?? '99').localeCompare(b.start ?? '99') || a.n - b.n)
		.slice(0, MAX_ITEMS)
		.sort((a, b) => (a.start ?? '99').localeCompare(b.start ?? '99') || a.n - b.n)
		.map((x) => x.text);
	const more = all.length - shown.length;
	if (more) shown.push(`${more} ${more === 1 ? 'cosa' : 'cosas'} más`);
	const day = `${i.date === i.today ? 'Hoy' : 'Mañana'}, ${DAY_NAMES[wd].toLowerCase()} ${Number(i.date.slice(8))}${i.off ? ` (${i.off})` : ''}`;
	const what = list(shown) || (i.events ? 'nada apuntado' : '');
	return `${day}${what ? `: ${what}` : ''}.${i.events ? '' : ' No he podido leer el calendario.'}`;
}

export function suggestWake(i: WakeInput): WakeSuggestion {
	const p = pick(i);
	const time = minutesToHHMM(Math.max(0, Math.floor(p.min / 5) * 5));
	return { time, summary: summaryOf(i), reason: `Te recomiendo las ${say(time)}: ${p.why}.${whereabouts(i)}` };
}
