// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Registro de avisos: cada aviso se guarda antes de mandarlo, así que si falla (o el dashboard se
// reinicia a medias) se reintenta, y queda en la bandeja (inbox.ts).
import { db } from './db';
import { decrypt, encrypt, encryptionReady } from './secret';
import type { Channel } from './notice-rules';
import type { Notice, Ref } from './notify';
import type { NoticeKind } from '#lib/notices.ts';

export type NoticeStatus = 'sending' | 'held' | 'retry' | 'sent' | 'failed' | 'skipped' | 'muted' | 'seen';
export type NoticeRow = {
	id: number;
	title: string;
	body: string;
	path: string | null;
	status: NoticeStatus;
	/** El aviso entero y sus canales, hasta que sale (cifrado si hay ENCRYPTION_KEY) */
	payload: string | null;
	sent_by: string | null;
	error: string | null;
	attempts: number;
	third: number;
	tg_message: number | null;
	created_at: number;
	next_at: number | null;
	expires_at: number;
	sent_at: number | null;
	kind: NoticeKind;
	/** Los que comparten grupo salen una sola vez en la bandeja */
	grp: string | null;
	/** Lo que se puede hacer con él (Ref) */
	ref: string | null;
	read_at: number | null;
	snoozed: number;
	/** Lo que hiciste: «Hecho», «Pospuesto: mañana a las 09:00»… */
	result: string | null;
};

const AAD = 'notices.payload';
const pack = (n: Notice, channels: Channel[]) => {
	const s = JSON.stringify({ n, channels });
	return encryptionReady() ? encrypt(s, AAD) : s;
};
const unpack = (s: string) => JSON.parse(s.startsWith('{') ? s : decrypt(s, AAD)) as { n: Notice; channels: Channel[] };

/** Sobre qué va el aviso, para poder hacerlo desde la bandeja */
export const refOf = (n: Notice): Ref | null =>
	n.todo ? { kind: 'todo', ...n.todo } : n.habit ? { kind: 'habit', ...n.habit } : n.step ? { kind: 'step', ...n.step } : n.nudge ? { kind: 'nudge', id: n.nudge } : null;

const refGroup = (r: Ref | null) =>
	!r ? null : r.kind === 'todo' ? `todo:${r.list}:${r.uid}` : r.kind === 'habit' ? `habito:${r.habitId}:${r.date}` : r.kind === 'step' ? `paso:${r.itemId}` : `tars:${r.id}`;
export const groupOf = (n: Notice) => n.group ?? refGroup(refOf(n));
export const settleRef = (r: Ref, result: string) => settle(refGroup(r)!, result);

export function record(n: Notice, channels: Channel[], status: 'sending' | 'held' | 'muted', nextAt: number | null, expiresAt: number, opts: { snoozed?: boolean } = {}): number {
	const now = Date.now();
	const ref = refOf(n);
	const r = db
		.prepare('INSERT INTO notices (title, body, path, status, payload, third, created_at, next_at, expires_at, kind, grp, ref, read_at, snoozed) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
		.run(
			n.title.slice(0, 200),
			// De los correos solo queda el título: lo que dicen no se guarda en el servidor
			n.sensitive ? '' : n.body.slice(0, 1500),
			n.path ?? null,
			status,
			status === 'muted' ? null : pack(n, channels),
			n.third || n.sensitive ? 1 : 0,
			// Un pospuesto cuenta desde que vuelve
			opts.snoozed && nextAt ? nextAt : now,
			nextAt,
			expiresAt,
			n.kind,
			groupOf(n),
			ref ? JSON.stringify(ref) : null,
			status === 'muted' ? now : null,
			opts.snoozed ? 1 : 0
		);
	return Number(r.lastInsertRowid);
}

export function markSent(id: number, by: Channel[], tgMessage: number | null) {
	db.prepare('UPDATE notices SET status = ?, sent_by = ?, tg_message = ?, sent_at = ?, payload = NULL, next_at = NULL, error = NULL WHERE id = ?').run(by.length ? 'sent' : 'skipped', by.join(','), tgMessage, Date.now(), id);
}

export function markFailed(id: number, error: string, attempts: number, nextAt: number | null) {
	if (nextAt) db.prepare("UPDATE notices SET status = 'retry', error = ?, attempts = ?, next_at = ? WHERE id = ?").run(error.slice(0, 300), attempts, nextAt, id);
	else db.prepare("UPDATE notices SET status = 'failed', snoozed = 0, error = ?, attempts = ?, next_at = NULL, payload = NULL WHERE id = ?").run(error.slice(0, 300), attempts, id);
}

export type Due = { id: number; n: Notice; channels: Channel[]; attempts: number; created_at: number; expires_at: number; held: boolean };

/** Los que toca mandar ahora: los que esperaban al final del silencio y los que fallaron. */
export function dueNotices(now: number): Due[] {
	const rows = db.prepare("SELECT * FROM notices WHERE status IN ('sending', 'held', 'retry') AND next_at <= ? ORDER BY id LIMIT 20").all(now) as NoticeRow[];
	const out: Due[] = [];
	for (const r of rows) {
		try {
			if (r.expires_at <= now) throw new Error(r.error ?? 'Caducó antes de poder mandarlo');
			out.push({ id: r.id, ...unpack(r.payload!), attempts: r.attempts, created_at: r.created_at, expires_at: r.expires_at, held: r.status === 'held' });
		} catch (e) {
			markFailed(r.id, e instanceof Error ? e.message : String(e), r.attempts, null);
		}
	}
	return out;
}

export const noticeRow = (id: number) => db.prepare('SELECT * FROM notices WHERE id = ?').get(id) as NoticeRow | undefined;

/** Lo repetido comparte grupo; lo demás va suelto */
export const groupKey = (r: { id: number; grp: string | null }) => r.grp ?? `n:${r.id}`;

/** Cuántos hay sin leer (lo repetido cuenta una vez): el número de la campana y del icono */
export const unreadCount = () => (db.prepare("SELECT COUNT(DISTINCT COALESCE(grp, 'n:' || id)) AS n FROM notices WHERE read_at IS NULL AND snoozed = 0").get() as { n: number }).n;

/**
 * Da por visto un grupo y, si lo que tenía pendiente ya está hecho o pospuesto, apunta qué pasó
 * (entonces tampoco vuelve lo que tuviera pospuesto). Lo que aún no había salido ya no sale.
 */
export function settle(key: string, result: string | null, upTo = Number.MAX_SAFE_INTEGER) {
	const now = Date.now();
	const where = `COALESCE(grp, 'n:' || id) = ? AND id <= ? AND ${result ? 'result IS NULL' : 'read_at IS NULL AND snoozed = 0'}`;
	db.transaction(() => {
		db.prepare(`UPDATE notices SET status = 'seen', payload = NULL, next_at = NULL, snoozed = 0, created_at = MIN(created_at, ?) WHERE ${where} AND status IN ('held', 'retry')`).run(now, key, upTo);
		db.prepare(`UPDATE notices SET read_at = COALESCE(read_at, ?), result = COALESCE(?, result) WHERE ${where}`).run(now, result, key, upTo);
	})();
}

/** Un pospuesto al que le llega la hora vuelve a estar sin leer */
export const wake = (id: number) => db.prepare('UPDATE notices SET snoozed = 0, read_at = NULL WHERE id = ? AND snoozed = 1').run(id);

/** Recordatorios sin leer: para quitarlos si los has hecho en otro sitio */
export const openTodos = () =>
	(db.prepare("SELECT * FROM notices WHERE kind = 'recordatorio' AND read_at IS NULL AND result IS NULL AND ref IS NOT NULL").all() as NoticeRow[]).map((r) => ({ key: groupKey(r), ref: JSON.parse(r.ref!) as Ref }));

export type SentNotice = { id: number; title: string; body: string; third: boolean; sent_at: number };
const toSent = (r: NoticeRow): SentNotice => ({ id: r.id, title: r.title, body: r.body, third: !!r.third, sent_at: r.sent_at! });

export function noticeByTelegram(messageId: number): SentNotice | null {
	const r = db.prepare("SELECT * FROM notices WHERE tg_message = ? AND status = 'sent'").get(messageId) as NoticeRow | undefined;
	return r ? toSent(r) : null;
}

/** Lo que se le ha mandado desde un momento (para que TARS sepa de qué le hablan) */
export function sentSince(t: number, limit = 4): SentNotice[] {
	return (db.prepare("SELECT * FROM notices WHERE status = 'sent' AND sent_at > ? ORDER BY sent_at DESC LIMIT ?").all(t, limit) as NoticeRow[]).map(toSent).reverse();
}

export const cleanupNotices = () => db.prepare('DELETE FROM notices WHERE created_at < ?').run(Date.now() - 30 * 86_400_000);
