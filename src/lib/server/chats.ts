// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Historial del chat de Claude: cada conversación (con tu dashboard o limpia) se guarda entera
// para poder volver a ella. La web la guarda tras cada respuesta; las del chat limpio, además,
// las completa el servidor al terminar (por si cerraste la web mientras pensaba).
import { db } from './db';

export type ChatMode = 'dash' | 'plain';
export type StoredMessage = {
	role: 'user' | 'assistant';
	content: string;
	files?: { id: string; name: string; type: string; size: number }[];
	[k: string]: unknown;
};
export type ChatSummary = { id: string; mode: ChatMode; title: string; created_at: number; updated_at: number; count: number; preview: string };

type Row = { id: string; mode: ChatMode; title: string; messages: string; created_at: number; updated_at: number };

export const CHAT_ID = /^[A-Za-z0-9_-]{8,40}$/;
const MAX_JSON = 2 * 1024 * 1024;

/** Título: lo primero que preguntaste (o el archivo que pasaste) */
export function titleOf(messages: StoredMessage[]): string {
	const first = messages.find((m) => m.role === 'user');
	const text = (first?.content ?? '').replace(/\s+/g, ' ').trim();
	const files = first?.files?.map((f) => f.name) ?? [];
	const t = text || (files.length ? files.join(', ') : 'Conversación');
	return t.length > 80 ? `${t.slice(0, 77).trimEnd()}…` : t;
}

const lastText = (messages: StoredMessage[]) => {
	const m = [...messages].reverse().find((x) => x.role === 'assistant' && x.content.trim()) ?? messages.at(-1);
	const t = (m?.content ?? '').replace(/[#*_`>|-]+/g, ' ').replace(/\s+/g, ' ').trim();
	return t.length > 110 ? `${t.slice(0, 107).trimEnd()}…` : t;
};

export function listChats(opts: { mode?: ChatMode | null; q?: string; limit?: number } = {}): ChatSummary[] {
	const where: string[] = [];
	const args: unknown[] = [];
	if (opts.mode) {
		where.push('mode = ?');
		args.push(opts.mode);
	}
	const q = opts.q?.trim();
	if (q) {
		where.push("(title LIKE ? ESCAPE '\\' OR messages LIKE ? ESCAPE '\\')");
		const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
		args.push(like, like);
	}
	const sql = `SELECT * FROM chats ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC LIMIT ?`;
	const rows = db.prepare(sql).all(...args, Math.min(opts.limit ?? 100, 300)) as Row[];
	return rows.map((r) => {
		let msgs: StoredMessage[] = [];
		try {
			msgs = JSON.parse(r.messages);
		} catch {
			/* conversación rota: sale sin vista previa */
		}
		return { id: r.id, mode: r.mode, title: r.title, created_at: r.created_at, updated_at: r.updated_at, count: msgs.length, preview: lastText(msgs) };
	});
}

export function getChat(id: string): (Omit<Row, 'messages'> & { messages: StoredMessage[] }) | null {
	const r = db.prepare('SELECT * FROM chats WHERE id = ?').get(id) as Row | undefined;
	if (!r) return null;
	let messages: StoredMessage[] = [];
	try {
		messages = JSON.parse(r.messages);
	} catch {
		/* vacía */
	}
	return { ...r, messages };
}

export function saveChat(id: string, mode: ChatMode, messages: StoredMessage[]) {
	if (!CHAT_ID.test(id)) throw new Error('id no válido');
	if (mode !== 'dash' && mode !== 'plain') throw new Error('Modo no válido');
	const clean = messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-200);
	if (!clean.length) return deleteChat(id);
	const json = JSON.stringify(clean);
	if (json.length > MAX_JSON) throw new Error('Conversación demasiado larga para guardarla');
	const now = Date.now();
	db.prepare(
		`INSERT INTO chats (id, mode, title, messages, created_at, updated_at) VALUES (?,?,?,?,?,?)
		 ON CONFLICT(id) DO UPDATE SET title = excluded.title, messages = excluded.messages, updated_at = excluded.updated_at`
	).run(id, mode, titleOf(clean), json, now, now);
}

/**
 * La respuesta del chat limpio al terminar: se añade si la web aún no la ha guardado
 * (la conversación guardada acaba justo en la pregunta que se ha respondido).
 */
export function appendReply(id: string, question: string, reply: StoredMessage) {
	const c = getChat(id);
	const last = c?.messages.at(-1);
	if (!c || last?.role !== 'user' || last.content !== question) return;
	saveChat(id, c.mode, [...c.messages, reply]);
}

export function deleteChat(id: string) {
	db.prepare('DELETE FROM chats WHERE id = ?').run(id);
}

/** Ids de archivos del chat que siguen en alguna conversación (no se borran) */
export function referencedFiles(): Set<string> {
	const ids = new Set<string>();
	for (const r of db.prepare("SELECT messages FROM chats WHERE messages LIKE '%\"files\"%'").all() as { messages: string }[])
		for (const m of r.messages.matchAll(/"id":"([a-f0-9]{24})"/g)) ids.add(m[1]);
	return ids;
}
