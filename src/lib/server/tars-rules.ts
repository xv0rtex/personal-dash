// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de la iniciativa de TARS que no dependen de nada (ni base de datos ni red): cuántas veces te
// escribe, qué tema gana y qué huecos tienes. Aparte para poder probarlas (tars-rules.test.ts).
export const LEVELS = ['off', 'calm', 'normal', 'pushy'] as const;
export type Level = (typeof LEVELS)[number];

/** Propuestas al día como mucho (además del resumen de la mañana) y cuánto tiene que valer un tema para molestarte */
export const PLAN: Record<Level, { max: number; min: number; evening: boolean }> = {
	off: { max: 0, min: Infinity, evening: false },
	calm: { max: 1, min: 70, evening: false },
	normal: { max: 2, min: 45, evening: true },
	pushy: { max: 4, min: 30, evening: true }
};

/**
 * ¿Es buen momento, y cuánto tiene que valer lo que diga? El momento lo elige él: nunca en mitad de un
 * evento ni con menos de tres horas desde la última; por la mañana, solo si es importante; desde media
 * tarde, lo normal. Infinity = ahora no.
 */
export function bar(o: { min: number; busy: Span[]; sent: number; sinceLast: number; level: Level }): number {
	const p = PLAN[o.level];
	if (o.min < 10 * 60 || o.min >= 21 * 60 || o.sent >= p.max || o.sinceLast < 180) return Infinity;
	if (o.busy.some((e) => o.min >= e.start && o.min < e.end)) return Infinity;
	// Con algo en menos de media hora no le va a dar tiempo; al final de la tarde ya da igual
	if (o.min < 19 * 60 && o.busy.some((e) => e.start > o.min && e.start - o.min < 30)) return Infinity;
	const base = o.min >= 17 * 60 + 30 ? p.min : o.min >= 13 * 60 ? Math.max(p.min, 62) : Math.max(p.min, 75);
	return base + o.sent * 8;
}

/** Con qué te suele pillar bien: cuánto caso haces a esa parte del día comparado con el resto */
const band = (hour: number) => (hour < 13 ? 0 : hour < 17 ? 1 : hour < 20 ? 2 : 3);
export function hourWeight(past: Past[], hour: number, hourOf: (at: number) => number, now: number): number {
	const mine = past.filter((p) => now - p.at < 30 * DAY && now - p.at > 6 * HOUR && p.answer !== 'luego' && !FIXED.has(p.kind));
	const here = mine.filter((p) => band(hourOf(p.at)) === band(hour));
	if (here.length < 4 || mine.length - here.length < 4) return 1;
	const rate = (x: Past[]) => x.filter((p) => YES.has(p.answer)).length / x.length;
	return Math.min(1.2, Math.max(0.75, 1 + (rate(here) - rate(mine)) * 0.6));
}

export type Kind = 'proyecto' | 'entrega' | 'racha' | 'regalo' | 'recordatorio' | 'logro' | 'patron' | 'idea';
export const KIND_LABEL: Record<Kind, string> = {
	proyecto: 'Proyectos parados',
	entrega: 'Entregas',
	racha: 'Rachas de hábitos',
	regalo: 'Regalos',
	recordatorio: 'Recordatorios atrasados',
	logro: 'Logros',
	patron: 'Patrones',
	idea: 'Ideas suyas'
};

/** Lo que contestaste: '' = todavía nada */
export type Answer = '' | 'voy' | 'reserva' | 'hecho' | 'luego' | 'no' | 'deja' | 'deshecho';
export type Past = { kind: string; key: string; answer: string; at: number };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const YES = new Set(['voy', 'reserva', 'hecho']);
/** Lo que va a su hora o no pide nada: no dice si te ha pillado bien */
const FIXED = new Set(['manana', 'noche', 'charla', 'logro', 'plan', 'movido', 'sobra', 'madruga', 'carrera']);

/** ¿Puede hacer algo por su cuenta? Dos al día; si le deshaces las dos últimas, para una semana. */
export function mayAct(past: Past[], today: (at: number) => boolean, now: number): boolean {
	const mine = past.filter((p) => p.kind === 'acto');
	if (mine.filter((p) => today(p.at)).length >= 2) return false;
	const last = mine.slice(0, 2);
	return !(last.length === 2 && last.every((p) => p.answer === 'deshecho') && now - last[0].at < 7 * DAY);
}

/** De un patrón se habla una vez al mes, y de patrones, cada tres días como mucho */
export const patternDue = (key: string, past: Past[], now: number) => !past.some((p) => (p.key === key ? now - p.at < 28 * DAY : p.key.startsWith('patron:') && now - p.at < 3 * DAY));

/**
 * Cuánto pesa un tipo de aviso según cómo has respondido el último mes: sube si le haces caso y baja
 * si lo ignoras. Cuatro seguidos sin éxito y descansa una semana (0). `past`, del más nuevo al más viejo.
 */
export function kindWeight(kind: Kind, past: Past[], now: number): number {
	if (kind === 'logro') return 1; // no pide nada: no hay a qué contestar
	// Lo de las últimas 6 horas sin contestar aún no cuenta como ignorado; «luego» no es ni sí ni no
	const mine = past.filter((p) => p.kind === kind && now - p.at < 30 * DAY && p.answer !== 'luego' && (p.answer || now - p.at > 6 * HOUR));
	const last = mine.slice(0, 4);
	if (last.length === 4 && last.every((p) => !YES.has(p.answer)) && now - last[0].at < 7 * DAY) return 0;
	let w = 1;
	for (const p of mine) w += YES.has(p.answer) ? 0.1 : p.answer === 'deja' ? -0.2 : p.answer === 'no' ? -0.1 : -0.08;
	return Math.min(1.3, Math.max(0.4, w));
}

export type Scored = { kind: Kind; key: string; score: number };

/** Los temas que merecen la pena ahora, del mejor al peor: sin los silenciados ni lo dicho en los dos últimos días. */
export function rank<T extends Scored>(cands: T[], past: Past[], muted: Set<string>, min: number, now: number): T[] {
	const recent = new Set(past.filter((p) => now - p.at < 2 * DAY - 2 * HOUR).map((p) => p.key));
	return cands
		.filter((c) => !muted.has(c.key) && !recent.has(c.key))
		.map((c) => ({ ...c, score: c.score * kindWeight(c.kind, past, now) }))
		.filter((c) => c.score >= min)
		.sort((a, b) => b.score - a.score);
}

export type Span = { start: number; end: number };

/** Huecos libres (en minutos del día) de al menos `len` entre `from` y `to` */
export function freeGaps(busy: Span[], from: number, to: number, len: number): Span[] {
	const out: Span[] = [];
	let cur = from;
	for (const b of [...busy].sort((a, b) => a.start - b.start)) {
		if (Math.min(b.start, to) - cur >= len) out.push({ start: cur, end: Math.min(b.start, to) });
		cur = Math.max(cur, b.end);
	}
	if (to - cur >= len) out.push({ start: cur, end: to });
	return out;
}

/** Rachas que merece la pena celebrar */
export const isMilestone = (n: number) => [7, 14, 21, 30, 50, 75].includes(n) || (n >= 100 && n % 50 === 0) || n === 365;
