// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Memoria del asistente:
// - Notas: lo que el usuario le pide que recuerde («apúntate que el taller me cobró 80 €»).
//   No son recordatorios con aviso (eso va a Recordatorios): son cosas que saber.
// - Llamadas: la conversación de cada llamada de voz y un resumen corto, para que la
//   siguiente llamada sepa de qué se habló.
import { OWNER } from '#lib/server/config.ts';
import { feature } from './features';
import { cerebroActive } from './cerebro';
import { maybeNote } from './cerebro-lector';
import { db } from './db';
import { runClaudeCli } from './claude';
import { config } from './config';
import { CHANNEL, recentTalks, threadsContext } from './talk';
import { longDate } from '#lib/time.ts';

export const TOPICS = ['preferencias', 'tu', 'uni', 'trabajo', 'casa', 'personas', 'proyectos', 'otros'] as const;
export type Topic = (typeof TOPICS)[number];
export const TOPIC_LABEL: Record<Topic, string> = {
	preferencias: 'Cómo quiere que lo hagas',
	tu: 'Sobre él',
	uni: 'Universidad',
	trabajo: 'Trabajo',
	casa: 'Casa, homelab y aparatos',
	personas: 'Gente',
	proyectos: 'Proyectos y aficiones',
	otros: 'Otros'
};
export const topicOf = (t: unknown): Topic => ((TOPICS as readonly string[]).includes(String(t)) ? (t as Topic) : 'otros');

/** De dónde sale: a mano (Ajustes), el asistente (remember) o la revisión automática */
export type NoteSource = 'manual' | 'chat' | 'auto';
export type Note = { id: number; text: string; created_at: number; topic: Topic; source: NoteSource; updated_at: number | null };

const MAX_NOTE = 1000;

/** Registro de cambios (para verlos y deshacerlos en Ajustes › Memoria) */
function log(op: 'add' | 'update' | 'delete', noteId: number, before: Note | null, after: Note | null, source: string, why?: string | null) {
	db.prepare('INSERT INTO memory_log (at, op, note_id, before, after, source, why) VALUES (?,?,?,?,?,?,?)').run(
		Date.now(),
		op,
		noteId,
		before ? JSON.stringify(before) : null,
		after ? JSON.stringify(after) : null,
		source,
		why ? String(why).slice(0, 200) : null
	);
	db.prepare('DELETE FROM memory_log WHERE id NOT IN (SELECT id FROM memory_log ORDER BY id DESC LIMIT 300)').run();
}

/** Con el cerebro, la memoria antigua es de solo lectura (hasta que el usuario confirme la migración) */
function writable() {
	if (cerebroActive()) throw new Error('La memoria antigua es de solo lectura: ahora todo va al cerebro');
}

export function addNote(text: string, topic: unknown = 'otros', source: NoteSource = 'chat', why?: string | null): Note {
	writable();
	const clean = text.trim().slice(0, MAX_NOTE);
	if (!clean) throw new Error('La nota está vacía');
	const r = db.prepare('INSERT INTO notes (text, created_at, topic, source) VALUES (?, ?, ?, ?)').run(clean, Date.now(), topicOf(topic), source);
	const n = getNote(Number(r.lastInsertRowid))!;
	log('add', n.id, null, n, source, why);
	return n;
}

export const getNote = (id: number) => db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as Note | undefined;

export function updateNote(id: number, patch: { text?: string; topic?: unknown }, source: NoteSource = 'chat', why?: string | null): Note {
	writable();
	const before = getNote(id);
	if (!before) throw new Error('Esa nota no existe');
	const text = patch.text !== undefined ? patch.text.trim().slice(0, MAX_NOTE) : before.text;
	if (!text) throw new Error('La nota está vacía');
	const topic = patch.topic !== undefined ? topicOf(patch.topic) : before.topic;
	if (text === before.text && topic === before.topic) return before;
	db.prepare('UPDATE notes SET text = ?, topic = ?, updated_at = ? WHERE id = ?').run(text, topic, Date.now(), id);
	const after = getNote(id)!;
	log('update', id, before, after, source, why);
	return after;
}

export function deleteNote(id: number, source: NoteSource = 'chat', why?: string | null) {
	writable();
	const before = getNote(id);
	db.prepare('DELETE FROM notes WHERE id = ?').run(id);
	if (before) log('delete', id, before, null, source, why);
}

export function restoreNote(n: Note) {
	writable();
	db.prepare('INSERT OR REPLACE INTO notes (id, text, created_at, topic, source, updated_at) VALUES (?, ?, ?, ?, ?, ?)').run(
		n.id,
		n.text,
		n.created_at,
		topicOf(n.topic),
		n.source ?? 'chat',
		n.updated_at ?? null
	);
}

export type MemoryChange = { id: number; at: number; op: 'add' | 'update' | 'delete'; note_id: number; before: Note | null; after: Note | null; source: string; why: string | null; undone: boolean };

export function memoryChanges(limit = 40): MemoryChange[] {
	return (db.prepare('SELECT * FROM memory_log ORDER BY id DESC LIMIT ?').all(limit) as (Omit<MemoryChange, 'before' | 'after' | 'undone'> & { before: string | null; after: string | null; undone: number })[]).map(
		(r) => ({ ...r, before: r.before ? JSON.parse(r.before) : null, after: r.after ? JSON.parse(r.after) : null, undone: !!r.undone })
	);
}

/** Deshace un cambio: lo añadido se borra, lo cambiado o borrado vuelve como estaba. */
export function undoChange(id: number) {
	writable();
	const c = memoryChanges(300).find((x) => x.id === id);
	if (!c) throw new Error('Ese cambio ya no está en el registro');
	if (c.undone) return;
	if (c.op === 'add') db.prepare('DELETE FROM notes WHERE id = ?').run(c.note_id);
	else if (c.before) restoreNote(c.before);
	db.prepare('UPDATE memory_log SET undone = 1 WHERE id = ?').run(id);
}

export const allNotes = () => db.prepare('SELECT * FROM notes ORDER BY topic, created_at').all() as Note[];

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Notas que contienen todas las palabras de la búsqueda (sin tildes), las más nuevas primero. */
export function searchNotes(query = '', limit = 30): Note[] {
	const all = db.prepare('SELECT * FROM notes ORDER BY COALESCE(updated_at, created_at) DESC').all() as Note[];
	const words = fold(query)
		.split(/\s+/)
		.filter((w) => w.length > 2);
	const hits = words.length ? all.filter((n) => words.every((w) => fold(n.text).includes(w))) : all;
	// Si con todas las palabras no hay nada, vale con alguna
	const loose = words.length && !hits.length ? all.filter((n) => words.some((w) => fold(n.text).includes(w))) : hits;
	return loose.slice(0, limit);
}

export const noteCount = () => (db.prepare('SELECT COUNT(*) AS n FROM notes').get() as { n: number }).n;

// ---- Llamadas ----------------------------------------------------------------

export type CallLog = { id: number; via: string; started_at: number; ended_at: number; transcript: string; summary: string | null };

export function logCall(input: { via: string; startedAt: number; endedAt: number; transcript: string }) {
	const transcript = input.transcript.trim().slice(0, 20000);
	if (!transcript) return;
	const r = db
		.prepare('INSERT INTO call_logs (via, started_at, ended_at, transcript) VALUES (?, ?, ?, ?)')
		.run(input.via.slice(0, 20), input.startedAt, input.endedAt, transcript);
	const id = Number(r.lastInsertRowid);
	// Solo guardamos las últimas 100
	db.prepare('DELETE FROM call_logs WHERE id NOT IN (SELECT id FROM call_logs ORDER BY id DESC LIMIT 100)').run();
	summarize(id, transcript).catch((e) => console.warn('[memoria] no pude resumir la llamada:', e instanceof Error ? e.message : e));
	// Y lo que haya que apuntar o corregir de lo que se habló
	// A la memoria, solo lo que dijo el usuario: las frases de Claude pueden traer cosas de terceros (A3)
	const said = transcript
		.split('\n')
		.filter((l) => !/^Claude:/.test(l))
		.join('\n');
	import('./memory-review')
		.then((m) => m.reviewConversation(`llamada ${input.via}`, said))
		.catch((e) => console.warn('[memoria] no pude revisar la llamada:', e instanceof Error ? e.message : e));
}

async function summarize(id: number, transcript: string) {
	const r = await runClaudeCli({
		model: config.claudeCodeSummaryModel,
		timeoutMs: 90_000,
		purpose: 'memoria',
		system:
			`Resumes llamadas de voz entre ${OWNER} y su asistente para que el asistente se acuerde en la siguiente llamada. ` +
			`Escribe en español de España, en 1 a 3 frases, solo lo que merezca recordar: qué quería ${OWNER}, qué se hizo (eventos, recordatorios…) y qué quedó pendiente. ` +
			'Sin saludos ni despedidas. Si no hubo nada relevante, responde exactamente: «Llamada corta sin nada relevante».',
		prompt: `<llamada>\n${transcript}\n</llamada>`
	});
	const summary = r.text.trim().slice(0, 600);
	if (summary) db.prepare('UPDATE call_logs SET summary = ? WHERE id = ?').run(summary, id);
}

export function recentCalls(limit = 3): CallLog[] {
	return db.prepare('SELECT * FROM call_logs ORDER BY started_at DESC LIMIT ?').all(limit) as CallLog[];
}

const hhmm = (ms: number) => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
const day = (ms: number) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Madrid' }).format(ms);

/**
 * Lo que sabe de él, en corto, para lo que TARS escribe por su cuenta (sin lo delicado). Con el cerebro,
 * cómo piensa y en qué está; sin él, las notas.
 */
export function aboutHim(): string {
	if (!feature('memoria') && !cerebroActive()) return '';
	const known = cerebroActive()
		? [maybeNote('wiki/hot.md', 1800), maybeNote('wiki/ahora.md', 1800)].filter(Boolean).join('\n\n')
		: allNotes().map((n) => `- ${n.text.slice(0, 200)}`).join('\n').slice(0, 3000);
	const talks = feature('memoria') ? recentTalks(4, true).map((t) => `- ${longDate(day(t.at))}: ${t.summary}`) : [];
	return [known, talks.length ? `De qué habéis hablado hace poco:\n${talks.join('\n')}` : ''].filter(Boolean).join('\n\n');
}

/**
 * Texto para el contexto del asistente: lo que sabe del usuario (por temas), las últimas conversaciones
 * (por escrito y de voz) y los temas abiertos. `aloud`: se va a oír, así que sin lo delicado.
 */
export function memoryContext(opts: { aloud?: boolean } = {}): string {
	if (!feature('memoria')) return '';
	const lines: string[] = [];
	// Con el cerebro, lo que sabe del usuario sale de él (aquí solo quedan las llamadas)
	const notes = cerebroActive() ? [] : allNotes();
	if (notes.length) {
		// Todo, por temas y con las preferencias primero (hasta ~9.000 caracteres; lo demás, con recall)
		let budget = 9000;
		const blocks: string[] = [];
		let left = 0;
		for (const t of TOPICS) {
			const mine = notes.filter((n) => n.topic === t).sort((a, b) => (b.updated_at ?? b.created_at) - (a.updated_at ?? a.created_at));
			if (!mine.length) continue;
			const rows: string[] = [];
			for (const n of mine) {
				const line = `- [nota ${n.id}] ${n.text.slice(0, 300)}`;
				if (budget - line.length < 0) {
					left++;
					continue;
				}
				budget -= line.length;
				rows.push(line);
			}
			if (rows.length) blocks.push(`${TOPIC_LABEL[t]}:\n${rows.join('\n')}`);
		}
		lines.push(
			`Lo que sabes de ${OWNER} (tu memoria; las preferencias de «Cómo quiere que lo hagas» se aplican siempre)` +
				(left ? ` — hay ${left} notas más, búscalas con recall` : '') +
				':\n' +
				blocks.join('\n\n')
		);
	}
	// Por escrito y de voz, juntas: así sabe por Telegram lo que le contaste en la web
	const talks = [
		...recentTalks(opts.aloud ? 5 : 8, !!opts.aloud).map((t) => ({ at: t.at, via: CHANNEL[t.source] ?? t.source, what: t.summary })),
		...recentCalls(3).map((c) => ({ at: c.started_at, via: `llamada, ${c.via}`, what: c.summary ?? `(sin resumen) ${c.transcript.split('\n').slice(-6).join(' / ').slice(0, 400)}` }))
	].sort((a, b) => b.at - a.at);
	if (talks.length) lines.push(`Vuestras últimas conversaciones:\n${talks.map((t) => `- ${longDate(day(t.at))} a las ${hhmm(t.at)} (${t.via}): ${t.what}`).join('\n')}`);
	const threads = threadsContext(!!opts.aloud);
	if (threads) lines.push(threads);
	return lines.join('\n\n');
}
