// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de Foco (con pruebas en focus-rules.test.ts): en qué, cuánto y qué cuenta.
export const LENGTHS = [20, 30, 45, 60, 90] as const;
export const EXTRA = 10;
const [MIN, MAX] = [5, 180];

/** p:12 (proyecto), h:3 (hábito) o t:Repasar inglés (lo que escribas) */
export type Subject = { kind: 'p' | 'h'; id: number } | { kind: 't'; text: string };

export function parseSubject(key: unknown): Subject | null {
	const m = typeof key === 'string' ? /^([pht]):([\s\S]+)$/.exec(key) : null;
	if (!m) return null;
	if (m[1] === 't') {
		const text = m[2].replace(/\s+/g, ' ').trim().slice(0, 60);
		return text ? { kind: 't', text } : null;
	}
	const id = Number(m[2]);
	return Number.isInteger(id) && id > 0 ? { kind: m[1] as 'p' | 'h', id } : null;
}

export const validLength = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= MIN && v <= MAX;

/** Lo que cuenta: entero si ha llegado al final; si lo cortas, los minutos completos */
export function minutesDone(r: { started_at: number; ends_at: number }, at: number): number {
	return Math.max(0, Math.floor((Math.min(at, r.ends_at) - r.started_at) / 60_000));
}

/** Se puede alargar si no pasa del máximo */
export const canExtend = (r: { started_at: number; ends_at: number }) => (r.ends_at - r.started_at) / 60_000 + EXTRA <= MAX;

/** La duración que se propone: la de la última vez o, en un hábito, su objetivo */
export function suggest(last: number | null, goal: number | null): number {
	const want = last ?? goal ?? 45;
	return LENGTHS.reduce((best, n) => (Math.abs(n - want) < Math.abs(best - want) ? n : best), LENGTHS[0] as number);
}
