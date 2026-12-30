// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La bandeja de avisos: todo lo que te ha mandado el dashboard (por la app, por Telegram…) en un solo
// sitio, con lo repetido junto y lo que se puede hacer con cada uno. Lo guarda notices.ts.
import { db, setSetting } from './db';
import { habitViews } from './habits';
import type { Channel } from './notice-rules';
import { groupKey, noticeRow, record, settle, type NoticeRow, type NoticeStatus } from './notices';
import { activeChannels, mutes, reminderHour, runRef, type Mute, type Ref } from './notify';
import { answerNudge, buttons, discreet, getNudge } from './tars';
import { canMute, groupNotices, KINDS, snoozeOptions, type NoticeKind, type SnoozeOp, type SnoozeOption } from '#lib/notices.ts';
import { addDays, hhmm, localParts, shortDate } from '#lib/time.ts';

export type InboxItem = {
	id: number;
	key: string;
	kind: NoticeKind;
	title: string;
	body: string;
	path: string | null;
	at: number;
	unread: boolean;
	/** Lo has pospuesto y aún no ha vuelto */
	snoozed: boolean;
	status: NoticeStatus;
	by: Channel[];
	error: string | null;
	/** Cuándo vuelve (pospuesto) o sale (horas de silencio) */
	nextAt: number | null;
	/** Lo que hiciste con él */
	result: string | null;
	ops: { op: string; text: string }[];
	snooze: SnoozeOption[];
	older: { id: number; title: string; body: string; at: number }[];
};
export type Inbox = { unread: InboxItem[]; snoozed: InboxItem[]; read: InboxItem[]; mutes: Mute[]; lastId: number };

const DAY = 86_400_000;
const parseRef = (r: NoticeRow) => (r.ref ? (JSON.parse(r.ref) as Ref) : null);

function view(r: NoticeRow, now: number): Omit<InboxItem, 'older'> {
	const ref = parseRef(r);
	const nudge = ref?.kind === 'nudge' ? getNudge(ref.id) : null;
	const snoozed = !!r.snoozed;
	let ops: InboxItem['ops'] = [];
	if (!snoozed && nudge) ops = buttons(nudge).flat();
	else if (!snoozed && ref && ref.kind !== 'nudge' && !r.result) ops = [{ op: ref.kind === 'habit' ? 'habit' : 'done', text: 'Hecho' }];
	return {
		id: r.id,
		key: groupKey(r),
		kind: r.kind,
		title: r.title,
		body: r.body,
		...(nudge?.kind === 'regalo' ? discreet(nudge) : {}),
		path: r.path && r.path !== '/' ? r.path : null,
		at: r.sent_at ?? r.created_at,
		unread: r.read_at === null && !snoozed,
		snoozed,
		status: r.status,
		by: (r.sent_by ? r.sent_by.split(',') : []) as Channel[],
		error: r.error,
		nextAt: r.next_at,
		result: r.result,
		ops,
		// Las propuestas de TARS traen su propio «Luego»
		snooze: r.result || snoozed || ref?.kind === 'nudge' || habitOver(ref) ? [] : snoozeOptions(r.kind, now, reminderHour())
	};
}
const habitOver = (ref: Ref | null) => ref?.kind === 'habit' && ref.date !== localParts().date;

export function inbox(now = Date.now()): Inbox {
	settleHabits();
	// Lo no leído sale siempre entero; de lo leído, lo último
	const rows = db
		.prepare(
			`SELECT * FROM notices WHERE read_at IS NULL OR snoozed = 1
			 UNION SELECT * FROM (SELECT * FROM notices WHERE read_at IS NOT NULL AND snoozed = 0 ORDER BY id DESC LIMIT 200)`
		)
		.all() as NoticeRow[];
	const all = rows.map((r) => view(r, now)).sort((a, b) => b.at - a.at || b.id - a.id);
	const groups = groupNotices(all.filter((n) => !n.snoozed)).map(({ last, older }) => ({
		...last,
		older: older.slice(0, 20).map(({ id, title, body, at }) => ({ id, title, body, at }))
	}));
	return {
		unread: groups.filter((g) => g.unread),
		snoozed: all.filter((n) => n.snoozed).sort((a, b) => (a.nextAt ?? 0) - (b.nextAt ?? 0)).map((n) => ({ ...n, older: [] })),
		read: groups.filter((g) => !g.unread),
		mutes: mutes(),
		lastId: rows.reduce((m, r) => Math.max(m, r.id), 0)
	};
}

/** Un aviso suelto (el que has tocado en el móvil), o null si ya no está */
export function inboxItem(id: number): InboxItem | null {
	const r = Number.isSafeInteger(id) && id > 0 ? noticeRow(id) : undefined;
	return r ? { ...view(r, Date.now()), older: [] } : null;
}

/** Los avisos de hábitos que ya has marcado (en la web, con el reloj…) dejan de estar pendientes */
export function settleHabits() {
	const rows = db.prepare("SELECT * FROM notices WHERE kind = 'habito' AND ref IS NOT NULL AND result IS NULL AND (read_at IS NULL OR snoozed = 1)").all() as NoticeRow[];
	if (!rows.length) return;
	const habits = habitViews();
	for (const r of rows) {
		const ref = parseRef(r);
		if (ref?.kind !== 'habit') continue;
		if (habits.find((h) => h.id === ref.habitId)?.week.find((w) => w.date === ref.date)?.done) settle(groupKey(r), 'Hecho');
	}
}

// ---- Lo que haces con un aviso ------------------------------------------------------------

const need = (id: number): NoticeRow => {
	const r = noticeRow(id);
	if (!r) throw new Error('Ese aviso ya no está');
	return r;
};

/** Leer uno lee los repetidos. Si esperaba al final del silencio, ya no hace falta que suene. */
export function markRead(id: number) {
	const r = need(id);
	settle(groupKey(r), null, id);
}

/** `upTo`: el último que había en pantalla; si ha llegado otro mientras, sigue sin leer */
export function markAllRead(upTo: number) {
	const now = Date.now();
	db.prepare("UPDATE notices SET status = 'seen', payload = NULL, next_at = NULL WHERE read_at IS NULL AND snoozed = 0 AND id <= ? AND status IN ('held', 'retry')").run(upTo);
	db.prepare('UPDATE notices SET read_at = ? WHERE read_at IS NULL AND snoozed = 0 AND id <= ?').run(now, upTo);
}

export const markUnread = (id: number) => db.prepare('UPDATE notices SET read_at = NULL WHERE id = ? AND snoozed = 0').run(id);

/** Los botones del aviso: los mismos que en Telegram */
export async function act(id: number, op: string): Promise<string> {
	const r = need(id);
	const ref = parseRef(r);
	if (!ref) throw new Error('Este aviso no tiene nada que marcar');
	if (ref.kind === 'nudge') return (await answerNudge(ref.id, op)).text;
	if (r.result) return 'Eso ya estaba hecho';
	if (op !== (ref.kind === 'habit' ? 'habit' : 'done')) throw new Error('Acción desconocida');
	return runRef(op, ref);
}

const whenText = (at: number) => {
	const d = localParts(new Date(at)).date;
	const today = localParts().date;
	return `${d === today ? 'hoy' : d === addDays(today, 1) ? 'mañana' : shortDate(d)} a las ${hhmm(new Date(at))}`;
};

export async function snooze(id: number, op: SnoozeOp): Promise<string> {
	const r = need(id);
	const ref = parseRef(r);
	const at = view(r, Date.now()).snooze.find((o) => o.op === op)?.at;
	if (!at) throw new Error('Este aviso ya no se puede posponer');
	const text = `Pospuesto: ${whenText(at)}`;
	// Un recordatorio cambia de hora en su lista: así el cambio se ve en todas partes
	if (ref?.kind === 'todo') {
		const p = localParts(new Date(at));
		await runRef('due', ref, `${p.date}T${hhmm(new Date(at))}`);
		return text;
	}
	settle(groupKey(r), text);
	const notice = {
		kind: r.kind,
		group: r.grp ?? undefined,
		title: r.title,
		body: r.body,
		path: r.path ?? undefined,
		third: !!r.third,
		timed: true,
		...(ref?.kind === 'habit' ? { habit: { habitId: ref.habitId, date: ref.date, name: ref.name } } : {}),
		...(ref?.kind === 'step' ? { step: { itemId: ref.itemId, text: ref.text } } : {})
	};
	record(notice, activeChannels(), 'held', at, at + DAY / 2, { snoozed: true });
	return text;
}

/** Quitar un pospuesto: ya no vuelve */
export function cancelSnooze(id: number) {
	db.prepare("UPDATE notices SET status = 'seen', payload = NULL, next_at = NULL, snoozed = 0, created_at = ?, read_at = ? WHERE id = ? AND snoozed = 1").run(Date.now(), Date.now(), id);
}

// ---- Silenciar un tipo -----------------------------------------------------------------------

/** Los de ese tipo siguen llegando a la bandeja, pero sin sonar. `days` null: hasta que lo quites. */
export function mute(kind: NoticeKind, days: number | null) {
	if (!canMute(kind)) throw new Error(`Los avisos de «${KINDS[kind].label}» no se pueden silenciar`);
	const now = Date.now();
	setSetting('notify.mutes', JSON.stringify([...mutes().filter((m) => m.kind !== kind), { kind, until: days ? now + days * DAY : null }]));
	// Los que estaban a punto de salir, tampoco (los que has pospuesto tú, sí)
	db.prepare("UPDATE notices SET status = 'muted', payload = NULL, next_at = NULL, read_at = COALESCE(read_at, ?) WHERE kind = ? AND snoozed = 0 AND status IN ('held', 'retry')").run(now, kind);
}
export const unmute = (kind: NoticeKind) => setSetting('notify.mutes', JSON.stringify(mutes().filter((m) => m.kind !== kind)));
