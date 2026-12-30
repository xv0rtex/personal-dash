// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas de la conversación de TARS que no dependen de nada (ni base de datos ni red): qué tema de los
// que le has contado retoma, cuándo pregunta y cuándo se calla. Con pruebas en talk-rules.test.ts.
import { addDays } from '#lib/time.ts';

/** no = no pregunta; seguir = solo por lo que le has contado; conocer = además, algo para conocerte mejor */
export const ASK_MODES = ['no', 'seguir', 'conocer'] as const;
export type AskMode = (typeof ASK_MODES)[number];

const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Cada cuánto, como mucho, una pregunta para conocerte */
export const KNOW_EVERY = 3;

export type NewThread = { topic: string; question: string; from: string; until: string; private: boolean };

/** Lo que propone Claude al repasar una conversación, comprobado: fechas con sentido y textos cortos */
export function parseThreads(raw: unknown, today: string): NewThread[] {
	const out: NewThread[] = [];
	for (const r of (Array.isArray(raw) ? raw : []).slice(0, 3) as Record<string, unknown>[]) {
		const topic = String(r?.tema ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
		const question = String(r?.pregunta ?? '').replace(/\s+/g, ' ').trim().slice(0, 240);
		if (!topic || !question) continue;
		const d = String(r.desde ?? '');
		const valid = ISO.test(d) && !Number.isNaN(Date.parse(d));
		// Sin fecha clara, mañana: hoy ya lo habéis hablado
		const from = valid && d > today ? d : addDays(today, 1);
		if (from > addDays(today, 180)) continue;
		// Si no dice que NO es delicado, se trata como si lo fuera
		out.push({ topic, question, from, until: addDays(from, 7), private: r.delicado !== false });
	}
	return out;
}

export type Pickable = { from_date: string; until_date: string; private: number };

/** El tema que toca hoy: lo delicado no lo saca él, y va primero lo que antes caduca */
export function pickThread<T extends Pickable>(open: T[], today: string): T | null {
	return open.filter((t) => !t.private && t.from_date <= today && t.until_date >= today).sort((a, b) => a.until_date.localeCompare(b.until_date))[0] ?? null;
}

export type Asked = { kind: 'seguir' | 'conocer'; answered: boolean; at: number };

/** Tres preguntas seguidas sin respuesta: descansa una semana. `past`, de la más nueva a la más vieja. */
export const tired = (past: Asked[], now: number) => past.length >= 3 && past.slice(0, 3).every((p) => !p.answered) && now - past[0].at < 7 * DAY;

/** ¿Toca una pregunta para conocerte? */
export function canKnow(mode: AskMode, past: Asked[], now: number): boolean {
	const last = past.find((p) => p.kind === 'conocer');
	// Media jornada de margen: se manda siempre a la misma hora
	return mode === 'conocer' && (!last || now - last.at >= KNOW_EVERY * DAY - DAY / 2);
}

/**
 * Lo que aún no se ha repasado de una conversación: desde después del último mensaje tuyo ya repasado
 * (y un poco de antes, para entenderlo). null si no hay nada nuevo tuyo.
 */
export function freshPart<T extends { role: string; content: string }>(history: T[], lastSeen: string | undefined, context = 4): T[] | null {
	const mine = history.map((m, i) => ({ m, i })).filter((x) => x.m.role === 'user');
	if (!mine.length) return null;
	if (lastSeen === undefined) return history;
	const seen = mine.findLast((x) => x.m.content === lastSeen);
	if (!seen) return history;
	return seen.i === mine.at(-1)!.i ? null : history.slice(Math.max(0, seen.i + 1 - context));
}
