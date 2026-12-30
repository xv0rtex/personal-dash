// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La conversación de TARS: de qué habéis hablado (chat, Telegram y apps; las llamadas van en memory.ts) y
// los temas que se le quedan para retomar («el jueves tengo el examen» → el viernes te pregunta).
// Sale del mismo repaso que la memoria (memory-review.ts), leyendo solo lo que dices tú. Es del
// dashboard, no conocimiento: se queda en su base de datos y no va al cerebro. Se ve y se borra en
// Ajustes › Memoria.
import { OWNER } from '#lib/server/config.ts';
import { looksSecret } from './cerebro';
import { db } from './db';
import { parseThreads, type Asked } from './talk-rules';
import { addDays, localParts, shortDate } from '#lib/time.ts';

const DAY = 86_400_000;

export type Talk = { id: number; key: string; source: string; at: number; summary: string; private: number };
/** abierto → preguntado → contado; o descartado (no quieres que te pregunte) */
export type ThreadStatus = 'abierto' | 'preguntado' | 'contado' | 'descartado';
export type Thread = { id: number; kind: 'seguir' | 'conocer'; topic: string; question: string; from_date: string; until_date: string; private: number; status: ThreadStatus; asked: number; asked_at: number | null; created_at: number };

export const listTalks = (limit = 30) => db.prepare('SELECT * FROM talks ORDER BY at DESC LIMIT ?').all(limit) as Talk[];
export const getThread = (id: number) => db.prepare('SELECT * FROM talk_threads WHERE id = ?').get(id) as Thread | undefined;
/** Los que aún puede retomar */
export const openThreads = () => db.prepare("SELECT * FROM talk_threads WHERE status = 'abierto' AND until_date >= ? ORDER BY from_date, id").all(localParts().date) as Thread[];
/** Lo que te ha preguntado estos días y aún no le has contestado */
export const waiting = () => db.prepare("SELECT * FROM talk_threads WHERE status = 'preguntado' AND asked_at > ? ORDER BY asked_at DESC LIMIT 3").all(Date.now() - 4 * DAY) as Thread[];
export const pastQuestions = (limit = 40) => db.prepare('SELECT * FROM talk_threads WHERE asked_at IS NOT NULL ORDER BY asked_at DESC LIMIT ?').all(limit) as Thread[];
export const askedLog = (): Asked[] => pastQuestions(20).map((t) => ({ kind: t.kind, answered: t.status === 'contado', at: t.asked_at! }));

export const deleteTalk = (id: number) => db.prepare('DELETE FROM talks WHERE id = ?').run(id);
/** Al borrarlo se va también lo que te escribió sobre ello */
export function deleteThread(id: number) {
	db.transaction(() => {
		db.prepare('DELETE FROM talk_threads WHERE id = ?').run(id);
		db.prepare('DELETE FROM nudges WHERE key = ?').run(threadKey(id));
	})();
}
export const threadKey = (id: number) => `charla:${id}`;

export function addThread(t: { kind: Thread['kind']; topic: string; question: string; from: string; until: string; private: boolean }): Thread {
	const r = db
		.prepare("INSERT INTO talk_threads (kind, topic, question, from_date, until_date, private, status, created_at) VALUES (?,?,?,?,?,?,'abierto',?)")
		.run(t.kind, t.topic, t.question, t.from, t.until, t.private ? 1 : 0, Date.now());
	return getThread(Number(r.lastInsertRowid))!;
}
/** Con el texto que ha salido de verdad, para que se entienda lo que contestas */
export const markAsked = (id: number, text: string) => db.prepare("UPDATE talk_threads SET status = 'preguntado', question = ?, asked = asked + 1, asked_at = ? WHERE id = ?").run(text, Date.now(), id);
export const setThreadStatus = (id: number, status: ThreadStatus) => db.prepare('UPDATE talk_threads SET status = ? WHERE id = ?').run(status, id);

/** «Ahora no»: lo intenta otra vez a los dos días; a la segunda, lo deja */
export function postpone(id: number) {
	const t = getThread(id);
	if (!t) return;
	const from = addDays(localParts().date, 2);
	if (t.asked >= 2) setThreadStatus(id, 'descartado');
	else db.prepare("UPDATE talk_threads SET status = 'abierto', from_date = ?, until_date = ? WHERE id = ?").run(from, addDays(from, 5), id);
}

// ---- Lo que sale de repasar una conversación --------------------------------------------------

/** Lo que se le pide a Claude además de la memoria (se añade al esquema del repaso) */
export const TALK_PROPS = {
	resumen: { type: ['string', 'null'], description: 'De qué habéis hablado, en una o dos frases; null si no hay nada que recordar' },
	resumen_delicado: { type: 'boolean' },
	temas: {
		type: 'array',
		maxItems: 2,
		items: {
			type: 'object',
			properties: { tema: { type: 'string' }, pregunta: { type: 'string' }, desde: { type: 'string', description: 'AAAA-MM-DD' }, delicado: { type: 'boolean' } },
			required: ['tema', 'pregunta', 'desde', 'delicado']
		}
	},
	cerrar: { type: 'array', items: { type: 'integer' } }
} as const;
export const TALK_REQUIRED = ['resumen', 'resumen_delicado', 'temas', 'cerrar'] as const;

export const TALK_SYSTEM =
	'\n\nAparte de eso, y con otro criterio (aquí SÍ vale lo pasajero), rellena lo que el asistente necesita para seguir la conversación otro día:\n' +
	`- resumen: una o dos frases con lo que ${OWNER} contó o quería, para que el asistente se acuerde la próxima vez. null si solo fue una orden suelta o una pregunta rápida. Si te paso lo anterior de la misma conversación, haz uno solo que lo junte todo.\n` +
	'- temas: como mucho dos cosas de su vida que quedan abiertas y por las que un amigo le preguntaría luego (un examen, una entrevista, un viaje, algo que le preocupa o le ilusiona). "tema" en 2 a 5 palabras; "pregunta" natural y abierta; "desde", el día en que ya tiene sentido preguntar (el siguiente a que pase). ' +
	'Nada de tareas ni recados (ya tienen recordatorios), ni de lo que ya está en la lista de temas abiertos. Casi siempre, ninguno.\n' +
	`- cerrar: los números de los temas abiertos que ${OWNER} ya ha contestado o contado en esta conversación, o por los que pide que no se le pregunte.\n` +
	'- delicado y resumen_delicado: true si va de salud, dinero, pareja, sexo, conflictos, religión, política o la intimidad de otra persona, o si tienes dudas. De los regalos, di solo «un regalo», sin decir cuál ni para quién.';

/** Lo que Claude tiene que saber para rellenarlo */
export function talkPrompt(key: string | null): string {
	const prev = key ? previous(key) : null;
	const list = [...waiting(), ...openThreads()];
	return (
		`Hoy es ${localParts().date}.\n` +
		`Temas abiertos: ${list.length ? JSON.stringify(list.slice(0, 20).map((t) => ({ id: t.id, tema: t.topic, pregunta: t.question, ya_preguntado: t.status === 'preguntado' }))) : 'ninguno'}\n` +
		(prev ? `Lo anterior de esta misma conversación: ${prev.summary}\n` : '') +
		'\n'
	);
}

const previous = (key: string) => db.prepare('SELECT * FROM talks WHERE key = ? AND at > ? ORDER BY at DESC LIMIT 1').get(key, Date.now() - DAY / 2) as Talk | undefined;

/** Guarda el resumen y los temas. Sin `key` (llamadas), el resumen ya lo guarda la propia llamada. */
export async function saveTalk(source: string, key: string | null, raw: Record<string, unknown> | null): Promise<void> {
	if (!raw) return;
	const summary = typeof raw.resumen === 'string' ? raw.resumen.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
	if (key && summary && !looksSecret(summary)) {
		const priv = raw.resumen_delicado === false ? 0 : 1;
		const prev = previous(key);
		if (prev) db.prepare('UPDATE talks SET summary = ?, private = ?, at = ? WHERE id = ?').run(summary, priv, Date.now(), prev.id);
		else db.prepare('INSERT INTO talks (key, source, at, summary, private) VALUES (?,?,?,?,?)').run(key, source, Date.now(), summary, priv);
	}
	const known = [...waiting(), ...openThreads()];
	const { settleNudge } = await import('./tars');
	for (const id of Array.isArray(raw.cerrar) ? raw.cerrar.map(Number) : []) {
		if (!known.some((t) => t.id === id)) continue;
		setThreadStatus(id, 'contado');
		settleNudge(threadKey(id), 'contado');
	}
	for (const t of parseThreads(raw.temas, localParts().date))
		if (!looksSecret(`${t.topic} ${t.question}`) && !known.some((k) => k.topic.toLowerCase() === t.topic.toLowerCase())) addThread({ kind: 'seguir', ...t });
}

/** Cada noche: las conversaciones de hace más de tres meses y los temas ya pasados se olvidan */
export function cleanupTalk() {
	db.prepare('DELETE FROM talks WHERE at < ?').run(Date.now() - 90 * DAY);
	db.prepare("DELETE FROM talk_threads WHERE until_date < ? AND status != 'descartado'").run(addDays(localParts().date, -90));
}

// ---- Contexto ---------------------------------------------------------------------------------

export const CHANNEL: Record<string, string> = { chat: 'en la web', telegram: 'por Telegram', app: 'desde una app' };

/** Lo último que habéis hablado por escrito. `safe`: sin lo delicado (la voz, que se oye, y lo que escribe él solo) */
export const recentTalks = (limit: number, safe: boolean) =>
	db.prepare(`SELECT * FROM talks WHERE at > ? ${safe ? 'AND private = 0' : ''} ORDER BY at DESC LIMIT ?`).all(Date.now() - 30 * DAY, limit) as Talk[];

/** Los temas que quedan abiertos, para el contexto del asistente */
export function threadsContext(safe: boolean): string {
	const ok = (t: Thread) => !safe || !t.private;
	const asked = waiting().filter(ok);
	const open = openThreads().filter(ok).slice(0, 8);
	const today = localParts().date;
	return [
		asked.length ? `Le has preguntado tú y aún no ha contestado (si su mensaje suelto encaja, es la respuesta):\n${asked.map((t) => `- ${t.topic}: «${t.question}»`).join('\n')}` : '',
		open.length
			? `Temas que te contó y puedes retomar si viene a cuento:\n${open.map((t) => `- ${t.topic}${t.from_date > today ? ` (desde el ${shortDate(t.from_date)})` : ''}${t.private ? ' [delicado: solo si lo saca él]' : ''}`).join('\n')}`
			: ''
	]
		.filter(Boolean)
		.join('\n\n');
}
