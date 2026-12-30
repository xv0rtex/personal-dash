// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El sueño sin reloj, sin base de datos ni red (sleep-rules.test.ts): el usuario lanza el atajo de la
// llamada de buenos días al dejar el móvil, así que duerme desde entonces hasta que suena la alarma.
import { addDays, localParts } from '../time.ts';

/** De cuándo a cuándo, en milisegundos */
export type NightGuess = { from: number; to: number };

const MIN_HOURS = 2;
const MAX_HOURS = 12;

/** A qué noche pertenece un momento: lo que acaba después de las 18:00 cuenta para el día siguiente */
export function nightDay(t: Date): string {
	const p = localParts(t);
	return p.hour >= 18 ? addDays(p.date, 1) : p.date;
}

/** Menos de 2 horas es una siesta o una prueba; más de 12, que lo ha dejado puesto con antelación. */
export function guessNight(from: number, to: number): NightGuess | null {
	const hours = (to - from) / 3_600_000;
	return hours >= MIN_HOURS && hours <= MAX_HOURS ? { from, to } : null;
}

export const guessMinutes = (g: NightGuess) => Math.round((g.to - g.from) / 60_000);

/** Lo guardado en los ajustes; null si no hay nada o no se entiende */
export function parseGuess(raw: string): NightGuess | null {
	try {
		const g = JSON.parse(raw);
		return Number.isFinite(g?.from) && Number.isFinite(g?.to) ? guessNight(g.from, g.to) : null;
	} catch {
		return null;
	}
}
