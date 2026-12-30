// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reglas del freno al scroll (con pruebas en freno-rules.test.ts): cuándo una apertura cuenta como
// nueva, cuándo se pregunta y qué se propone.

export const APPS = { instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', x: 'X', reddit: 'Reddit' } as const;
export type AppId = keyof typeof APPS;
export const isApp = (v: unknown): v is AppId => typeof v === 'string' && Object.hasOwn(APPS, v);

export type Answer = '' | 'sigo' | 'dejo';
export type Visit = { at: number; answer: Answer; answered_at: number | null };

/** iOS puede avisar dos veces seguidas de la misma apertura */
const ECHO_MS = 20_000;
/** Si cierras la pregunta sin contestar y vuelves enseguida, es la misma apertura */
const RETRY_MS = 60_000;

/**
 * nueva: cuenta y pregunta · repite: pregunta, pero no cuenta · sigue: ni cuenta ni pregunta.
 * Con «Seguir», entrar y salir de la app durante `graceMin` minutos es la misma visita.
 */
export function decide(last: Visit | undefined, now: number, graceMin: number): 'nueva' | 'repite' | 'sigue' {
	if (!last) return 'nueva';
	if (last.answer === 'sigo') return now - (last.answered_at ?? last.at) < graceMin * 60_000 ? 'sigue' : 'nueva';
	if (last.answer === 'dejo') return 'nueva';
	const ago = now - last.at;
	return ago < ECHO_MS ? 'sigue' : ago < RETRY_MS ? 'repite' : 'nueva';
}

const READING = /\b(lectura|leer|libros?)\b/i;
const EXERCISE = /\b(gym|gimnasio|deporte|entren\w*|ejercicio|correr|pesas|andar|vuelta)\b/i;

export const isLate = (hour: number) => hour >= 23 || hour < 6;

/** `key` identifica la propuesta para no repetirla; `text` es la frase tal cual se lee. `day`: solo de día */
export type Idea = { key: string; text: string; day?: boolean };

const stop = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const low = (s: string) => (/^\p{Lu}(?!\p{Lu})/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

export type HabitLike = { id: number; name: string; kind: string; unit: string | null; min_goal: number | null; weekly: number | null; streak: number; reminder_time: string | null };
/** Un hábito que falta hoy: cuál, con cuánto basta y qué racha está en juego */
export function habitIdea(h: HabitLike, hhmm: string): Idea | null {
	const reading = READING.test(h.name);
	// Lo que tiene su hora (la crema de las 23:00) no pinta nada a mediodía
	if (!reading && h.reminder_time && h.reminder_time > hhmm) return null;
	// En los de Sí / No, la versión mínima son minutos
	const least = h.min_goal ? `${h.min_goal} ${h.kind === 'count' ? (h.unit ?? 'veces') : 'min'}` : null;
	const how = least ? `: con ${least} ya cuenta` : reading ? ': lee aunque sean 2 páginas' : '';
	const streak = !h.weekly && h.streak > 1 ? ` Llevas ${h.streak} días seguidos.` : '';
	return { key: `habito:${h.id}`, text: `Hoy te falta «${h.name}»${how}.${streak}`, day: EXERCISE.test(h.name) };
}
export const gymIdea = (start: string | null, hhmm: string): Idea => ({
	key: 'gym',
	text: !start ? 'Hoy toca gym y aún no has ido.' : start > hhmm ? `Hoy tienes gym a las ${start}. Deja la bolsa preparada.` : `Tenías gym a las ${start} y no consta. ¿Vas ahora?`,
	day: true
});
export const runIdea = (title: string): Idea => ({ key: 'correr', text: `Hoy toca correr: ${low(stop(title))} Ponte las zapatillas.`, day: true });
export const todoIdea = (uid: string, summary: string): Idea => ({ key: `recordatorio:${uid}`, text: `Tienes pendiente «${summary}». Quítatelo de encima ahora.`, day: true });
export const projectIdea = (id: number, title: string, step: string): Idea => ({ key: `proyecto:${id}`, text: `Avanza 10 minutos en «${title}». Lo siguiente es: ${low(stop(step))}`, day: true });
export const ownIdea = (text: string): Idea => ({ key: `mia:${text.toLowerCase()}`, text: `Mejor esto: ${low(stop(text))}`, day: EXERCISE.test(text) });
const FALLBACK: Idea = { key: 'andar', text: 'No tienes nada pendiente: sal a andar 10 minutos sin el móvil.', day: true };
const sleep = (hhmm: string): Idea => ({ key: 'dormir', text: `Son las ${hhmm}. Deja el móvil y vete a dormir.` });

/** La que hace más que no sale (a igualdad, la primera). `recent`: claves, de más nueva a más vieja. */
export function pickIdea(ideas: Idea[], recent: string[], hhmm: string): Idea {
	const late = isLate(Number(hhmm.slice(0, 2)));
	const list = late ? [sleep(hhmm), ...ideas.filter((i) => !i.day)] : ideas.length ? ideas : [FALLBACK];
	let best = list[0];
	let bestAge = -1;
	for (const x of list) {
		const i = recent.indexOf(x.key);
		const age = i < 0 ? Infinity : i;
		if (age > bestAge) [best, bestAge] = [x, age];
	}
	return best;
}

/** Lo que enseña el menú del atajo: cuántas van y una sola propuesta, cada cosa en su línea */
export const question = (app: AppId, nth: number, idea: Idea): string =>
	`${nth === 1 ? `Primera vez que abres ${APPS[app]} hoy.` : `Es la ${nth}.ª vez que abres ${APPS[app]} hoy.`}\n\n${idea.text}`;

/** Media al día; null si aún no hay días suficientes para comparar */
export function average(days: { date: string; n: number }[], first: string, min = 3): number | null {
	const list = days.filter((d) => d.date >= first);
	return list.length < min ? null : list.reduce((s, d) => s + d.n, 0) / list.length;
}
