// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Avisos al móvil: notificaciones de la propia app (todo), Telegram (solo lo crítico, o todo si no
// tienes la app), la app de Home Assistant y el altavoz de casa.
import { randomBytes } from 'node:crypto';
import { config, integrations } from './config';
import { db, getSetting, setSetting } from './db';
import * as ha from './integrations/homeassistant';
import { findTodo, setTodoDue, setTodoStatus, todoLists } from './reminders';
import { importPending } from './reminders-import';
import * as tg from './integrations/telegram';
import { hasSubs, pushAll, type PushMsg } from './push';
import { canWait, inQuiet, nextRetry, quietEnd, route, type Channel, type Quiet } from './notice-rules';
import { cleanupNotices, dueNotices, groupOf, markFailed, markSent, openTodos, record, settle, settleRef, unreadCount, wake } from './notices';
import { getHabit, setLog } from './habits';
import { updateItem } from './projects';
import { canMute, isKind, type NoticeKind } from '#lib/notices.ts';
import { say, speakerReady } from './speaker';
import { addDays, localParts, localToDate } from '#lib/time.ts';

export type { Channel, Quiet };
export const CHANNEL_LABEL: Record<Channel, string> = { app: 'Notificaciones de la app', telegram: 'Telegram', ha: 'App de Home Assistant', speaker: 'Altavoz de casa' };

/** Canales configurados en el .env. */
export function availableChannels(): Channel[] {
	const out: Channel[] = [];
	if (hasSubs()) out.push('app');
	if (integrations.telegram() && config.telegramChatId) out.push('telegram');
	if (integrations.haNotify()) out.push('ha');
	if (speakerReady()) out.push('speaker');
	return out;
}

/** Canales elegidos en Ajustes (por defecto, todos los disponibles). */
export function activeChannels(): Channel[] {
	const avail = availableChannels();
	// La app va aparte: en cuanto activas las notificaciones en un dispositivo, cuenta (salvo que la apagues)
	const app = avail.includes('app') && getSetting('notify.app', '1') === '1' ? (['app'] as Channel[]) : [];
	const raw = getSetting('notify.channels');
	// El altavoz solo si lo activas tú: no se pone a hablar en casa por sorpresa
	if (!raw) return [...app, ...avail.filter((c) => c !== 'speaker' && c !== 'app')];
	try {
		const chosen = JSON.parse(raw) as Channel[];
		return [...app, ...avail.filter((c) => c !== 'app' && chosen.includes(c))];
	} catch {
		return [...app, ...avail.filter((c) => c !== 'app')];
	}
}

/** Para lo crítico: tus canales (sin el altavoz) y Telegram aunque lo tengas apagado */
export function criticalChannels(): Channel[] {
	const out = activeChannels().filter((c) => c !== 'speaker');
	return out.includes('telegram') || !availableChannels().includes('telegram') ? out : [...out, 'telegram'];
}

export const canNotify = () => activeChannels().length > 0;

// ---- Referencias cortas para los botones -----------------------------------

/** Sobre qué actúa el botón de un aviso */
export type Ref =
	| { kind: 'todo'; list: string; uid: string; summary: string }
	| { kind: 'habit'; habitId: number; date: string; name: string }
	| { kind: 'step'; itemId: number; text: string }
	| { kind: 'nudge'; id: number };

function makeRef(data: Ref): string {
	const id = randomBytes(6).toString('base64url');
	db.prepare('INSERT INTO notify_refs (id, data, created_at) VALUES (?,?,?)').run(id, JSON.stringify(data), Date.now());
	return id;
}

function readRef(id: string): Ref | null {
	const r = db.prepare('SELECT data FROM notify_refs WHERE id = ?').get(id) as { data: string } | undefined;
	return r ? (JSON.parse(r.data) as Ref) : null;
}

export function cleanupRefs() {
	db.prepare('DELETE FROM notify_refs WHERE created_at < ?').run(Date.now() - 14 * 86400000);
	cleanupNotices();
}

// ---- Envío --------------------------------------------------------------------

type Op = 'done' | 'snooze' | 'tomorrow' | 'habit';
const OPS: { op: Op; label: string; tg: string; ha: string }[] = [
	{ op: 'done', label: 'Hecho', tg: '✓ Hecho', ha: 'Hecho' },
	{ op: 'snooze', label: '+1 h', tg: '+1 h', ha: 'En 1 hora' },
	{ op: 'tomorrow', label: 'Mañana', tg: 'Mañana', ha: 'Mañana' }
];

export type Notice = {
	/** De qué va: es lo que se puede silenciar en la bandeja */
	kind: NoticeKind;
	/** Los que comparten grupo (el mismo disco, la caída y la vuelta de un servicio) salen juntos en la bandeja */
	group?: string;
	title: string;
	body: string;
	/** Recordatorio: añade botones Hecho / +1 h / Mañana */
	todo?: { list: string; uid: string; summary: string };
	/** Hábito: añade botón para marcarlo */
	habit?: { habitId: number; date: string; name: string };
	/** Paso de un proyecto: se puede marcar desde la bandeja */
	step?: { itemId: number; text: string };
	/** Propuesta de TARS: en la bandeja salen sus botones */
	nudge?: number;
	/** Crítico (seguridad, algo caído, un disco en peligro, correo urgente): además de a la app, va a Telegram */
	important?: boolean;
	/** Solo sirve ahora («sal a las 8:10»): con prisa en el móvil y sin esperar al silencio */
	urgent?: boolean;
	/** Lo has puesto tú a esa hora, o contesta a algo que acabas de pedir: suena aunque sea hora de silencio */
	timed?: boolean;
	/** Fuerza que espere (o no) al final del silencio */
	hold?: boolean;
	/** Lleva texto escrito por otros: si le contestas, TARS lo trata como dato y no como orden */
	third?: boolean;
	/** Correo: en el historial solo queda el título */
	sensitive?: boolean;
	/** Otros botones (solo Telegram) */
	buttons?: tg.TgButton[][];
	/** Minutos hasta que deja de tener sentido mandarlo (por defecto, 12 h) */
	ttlMin?: number;
	path?: string;
};

export type Mute = { kind: NoticeKind; until: number | null };
/** Tipos silenciados en la bandeja */
export function mutes(): Mute[] {
	try {
		return (JSON.parse(getSetting('notify.mutes', '[]')) as Mute[]).filter((m) => isKind(m.kind) && (m.until === null || m.until > Date.now()));
	} catch {
		return [];
	}
}

export function quietHours(): Quiet {
	try {
		const q = JSON.parse(getSetting('notify.quiet', '')) as Quiet;
		if (HM.test(q.from) && HM.test(q.to)) return { enabled: !!q.enabled, from: q.from, to: q.to };
	} catch {
		/* por defecto */
	}
	return { enabled: true, from: '00:00', to: '08:00' };
}
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Manda el aviso por los canales activos y devuelve por cuáles ha salido. Antes de mandarlo lo guarda:
 * si falla, se reintenta solo (con `retry: false`, lanza el error), y si es hora de silencio y puede
 * esperar, sale cuando acabe.
 */
export async function send(n: Notice, channels = activeChannels(), opts: { retry?: boolean } = {}): Promise<Channel[]> {
	const now = Date.now();
	const ttl = (n.ttlMin ?? 12 * 60) * 60_000;
	// Silenciado: se queda en la bandeja y no suena
	if (canMute(n.kind) && mutes().some((m) => m.kind === n.kind)) {
		record(n, channels, 'muted', null, now + ttl);
		return [];
	}
	const q = quietHours();
	if (opts.retry !== false && canWait(n) && inQuiet(q, new Date(now))) {
		const at = quietEnd(q, new Date(now));
		record(n, channels, 'held', at, at + ttl);
		return [];
	}
	// Si el proceso muere a medias, el planificador lo recoge a los 2 minutos
	const id = record(n, channels, 'sending', now + 2 * 60_000, now + ttl);
	return attempt(id, n, channels, 0, now + ttl, opts.retry !== false);
}

const inflight = new Set<number>();

async function attempt(id: number, n: Notice, channels: Channel[], attempts: number, expiresAt: number, retry = true): Promise<Channel[]> {
	inflight.add(id);
	try {
		const r = await deliver(id, n, channels, expiresAt);
		if (!r.sent.length && r.errors.length) {
			const err = r.errors.join(' · ');
			markFailed(id, err, attempts + 1, retry ? nextRetry(attempts + 1, Date.now(), expiresAt) : null);
			if (!retry) throw new Error(err);
			console.error('[notify]', err);
			return [];
		}
		if (r.errors.length) console.error('[notify]', r.errors.join(' · '));
		markSent(id, r.sent, r.tgMessage);
		return r.sent;
	} finally {
		inflight.delete(id);
	}
}

/** Los que esperaban al final del silencio y los que fallaron. Lo llama el planificador. */
export async function flushNotices(now = Date.now()) {
	if (!canNotify()) return;
	for (const d of dueNotices(now)) {
		if (inflight.has(d.id)) continue;
		wake(d.id);
		const late = !d.held && now - d.created_at > 10 * 60_000;
		const p = localParts(new Date(d.created_at));
		const n = late ? { ...d.n, body: `${d.n.body}\n(Aviso de las ${pad(p.hour)}:${pad(p.minute)}: no salió a la primera)` } : d.n;
		await attempt(d.id, n, d.channels, d.attempts, d.expires_at).catch((e) => console.error('[notify]', e));
	}
}

async function deliver(id: number, n: Notice, channels: Channel[], expiresAt: number): Promise<{ sent: Channel[]; errors: string[]; tgMessage: number | null }> {
	const ref = n.todo ? makeRef({ kind: 'todo', ...n.todo }) : n.habit ? makeRef({ kind: 'habit', ...n.habit }) : null;
	const ops = n.todo ? OPS : n.habit ? [{ op: 'habit' as Op, label: 'Marcar hecho', tg: '✓ Marcar hecho', ha: 'Marcar hecho' }] : [];
	// Lo que lleva botones se abre en la bandeja, con ellos a mano. Lo que TARS te pregunta se contesta en el chat
	const answer = !!ref || !!n.step || (!!n.buttons?.length && !n.path?.startsWith('/?'));
	const quick: PushMsg['actions'] = n.todo ? ['done', 'hora'] : n.habit ? ['habit'] : n.step ? ['done'] : [];
	const url = config.origin + (n.path ?? '/');
	const sent: Channel[] = [];
	const errors: string[] = [];
	let tgMessage: number | null = null;
	const routed = route(n, channels);
	const tgButtons = ref ? [ops.map((o) => ({ text: o.tg, data: `${o.op}:${ref}` }))] : n.buttons;
	const html = `<b>${tg.escapeHtml(n.title)}</b>\n${tg.escapeHtml(n.body)}`;

	await Promise.all(
		routed.map(async (c) => {
			try {
				if (c === 'app') {
					const r = await pushAll({ title: n.title, body: n.body, path: answer ? `/avisos?ver=${id}` : n.path, answer, actions: quick, tag: groupOf(n) ?? undefined, notice: id, unread: unreadCount(), urgent: n.urgent || n.timed || n.important, ttl: (expiresAt - Date.now()) / 1000 });
					if (r.ok) sent.push('app');
					// Con que falle uno (puede ser justo el móvil), va también por Telegram para no perderlo
					const lost = [...r.failed, ...r.gone];
					if (!lost.length && r.ok) return;
					if (!routed.includes('telegram') && channels.includes('telegram')) {
						const why = r.gone.length ? `\n\n<i>${tg.escapeHtml(r.gone.join(' y '))} ya no recibe las notificaciones de la app. Actívalas otra vez en Ajustes › Avisos.</i>` : '';
						tgMessage = (await tg.sendMessage(html + why, tgButtons)).message_id;
						sent.push('telegram');
						return;
					}
					if (!r.ok) throw new Error('no ha llegado a ningún dispositivo');
				} else if (c === 'speaker') {
					// En horas de silencio no habla (y no cuenta como fallo: los demás canales sí avisan)
					if ((await say(`${n.title}. ${n.body}`)) === 'quiet') return;
					sent.push(c);
				} else if (c === 'telegram') {
					tgMessage = (await tg.sendMessage(html, tgButtons)).message_id;
					sent.push(c);
				} else {
					await ha.notify(n.title, n.body, {
						url,
						tag: ref ?? undefined,
						actions: ref ? ops.map((o) => ({ action: `VIDA_${o.op.toUpperCase()}_${ref}`, title: o.ha })) : undefined
					});
					sent.push(c);
				}
			} catch (e) {
				const why = e instanceof Error ? e.message : String(e);
				errors.push(why.startsWith(CHANNEL_LABEL[c]) ? why : `${CHANNEL_LABEL[c]}: ${why}`);
			}
		})
	);
	return { sent, errors, tgMessage };
}

// ---- Botones ------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');
export const reminderHour = () => getSetting('reminders.hour', '09:00');

/** Ejecuta la acción de un botón. Devuelve el texto con el resultado. */
export async function runButton(op: Op, refId: string): Promise<string> {
	const ref = readRef(refId);
	return ref ? runRef(op, ref) : 'Este aviso ha caducado';
}

/** Hace lo del botón y lo apunta en la bandeja, venga de Telegram, de Home Assistant o de la propia bandeja. `due`: a la hora que se le diga. */
export async function runRef(op: string, ref: Ref, due = ''): Promise<string> {
	if (ref.kind === 'nudge') return 'Acción desconocida';
	if (ref.kind === 'step') {
		updateItem(ref.itemId, { done: true });
		settleRef(ref, 'Hecho');
		return `✓ Hecho: ${ref.text}`;
	}
	if (ref.kind === 'habit') {
		const h = getHabit(ref.habitId);
		if (!h) return 'Ese hábito ya no existe';
		setLog(h.id, ref.date, h.kind === 'bool' ? 1 : (h.goal ?? 1));
		settleRef(ref, 'Hecho');
		return `✓ ${ref.name} marcado`;
	}
	const item = findTodo(ref.list, ref.uid);
	if (!item) return 'Ese recordatorio ya no existe';
	if (op === 'done') {
		setTodoStatus(ref.list, ref.uid, true);
		settleRef(ref, 'Hecho');
		return `✓ Hecho: ${ref.summary}`;
	}
	const move = (to: string) => {
		setTodoDue(ref.list, ref.uid, to);
		const day = to.slice(0, 10) === localParts().date ? 'hoy' : 'mañana';
		settleRef(ref, `Pospuesto: ${day} a las ${to.slice(11)}`);
	};
	if (op === 'due') {
		move(due);
		return `⏰ ${ref.summary}`;
	}
	if (op === 'snooze') {
		const p = localParts(new Date(Date.now() + 60 * 60_000));
		const due = `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
		move(due);
		return `⏰ Te lo recuerdo a las ${due.slice(11)}: ${ref.summary}`;
	}
	if (op === 'tomorrow') {
		const due = `${addDays(localParts().date, 1)}T${reminderHour()}`;
		move(due);
		return `⏰ Mañana a las ${reminderHour()}: ${ref.summary}`;
	}
	return 'Acción desconocida';
}

// ---- Comprobación de recordatorios -----------------------------------------------

export function once(key: string): boolean {
	return db.prepare('INSERT OR IGNORE INTO notifications_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now()).changes > 0;
}

/** Momento del aviso de un recordatorio. Los de solo fecha, a la hora por defecto. */
export function dueInstant(due: string): Date {
	if (due.length <= 10) return localToDate(due, reminderHour());
	return localToDate(due.slice(0, 10), due.slice(11, 16));
}

export function watchedLists(): string[] | null {
	const raw = getSetting('reminders.lists');
	if (!raw) return null; // todas
	try {
		return JSON.parse(raw) as string[];
	} catch {
		return null;
	}
}

let lastCheck = 0;
const WINDOW = 2 * 60 * 60_000; // si el servidor estuvo parado, avisa de lo que venció hace menos de 2 h

export async function checkReminders(now = Date.now()) {
	if (now - lastCheck < 55_000) return;
	lastCheck = now;
	if (!canNotify() || getSetting('reminders.enabled', '1') !== '1') return;
	const watched = watchedLists();
	const lists = todoLists();
	// Los que has hecho (o borrado) dejan de estar pendientes en la bandeja
	for (const { key, ref } of openTodos()) {
		if (ref.kind !== 'todo') continue;
		// Si aún no se han traído de Home Assistant, que no esté no quiere decir que lo hayas hecho
		if (findTodo(ref.list, ref.uid)?.status !== 'needs_action' && importPending() === null) settle(key, 'Hecho');
	}
	for (const l of lists) {
		if (watched && !watched.includes(l.entityId)) continue;
		for (const i of l.items) {
			if (i.status !== 'needs_action' || !i.due) continue;
			const at = dueInstant(i.due).getTime();
			if (Number.isNaN(at) || at > now || now - at > WINDOW) continue;
			if (!once(`todo:${l.entityId}:${i.uid}:${i.due}`)) continue;
			const time = i.due.length > 10 ? ` · ${i.due.slice(11, 16)}` : '';
			await send({
				kind: 'recordatorio',
				title: 'Recordatorio',
				body: `${i.summary}\n${l.name}${time}`,
				todo: { list: l.entityId, uid: i.uid, summary: i.summary },
				timed: i.due.length > 10,
				path: '/casa#recordatorios'
			}).catch((e) => console.error('[recordatorios]', e));
		}
	}
}

// ---- Arranque de los oyentes de botones ----------------------------------------------

export function startNotificationListeners(onTelegramText: tg.TgHandlers['onText'], onTelegramFile?: tg.TgHandlers['onFile']) {
	if (integrations.telegram()) {
		tg.startTelegram({
			onText: onTelegramText,
			onFile: onTelegramFile,
			onButton: async (data, ctx) => {
				const [op, id] = data.split(':');
				if (op === 'ca' || op === 'cc') {
					const { confirmAction, cancelAction } = await import('./actions');
					try {
						const v = op === 'ca' ? await confirmAction(id) : await cancelAction(id);
						await ctx.answer(op === 'ca' ? 'Hecho' : 'Cancelado');
						await ctx.edit(`${tg.escapeHtml(ctx.originalText)}\n\n<i>${op === 'ca' ? '✓ ' + tg.escapeHtml(v.summary) : 'Cancelado'}</i>`);
					} catch (e) {
						await ctx.answer(e instanceof Error ? e.message : 'No se pudo');
					}
					return;
				}
				// Lo que contestas a una propuesta de TARS
				if (op === 'tn') {
					const [n, answer] = (id ?? '').split('.');
					try {
						const { answerNudge } = await import('./tars');
						const r = await answerNudge(Number(n), answer ?? '');
						await ctx.answer(r.text.slice(0, 190));
						await ctx.edit(`${tg.escapeHtml(ctx.originalText)}\n\n<i>${tg.escapeHtml(r.text)}</i>`, r.buttons);
					} catch (e) {
						await ctx.answer((e instanceof Error ? e.message : 'No se pudo').slice(0, 190));
					}
					return;
				}
				if (!['done', 'snooze', 'tomorrow', 'habit'].includes(op) || !id) return ctx.answer();
				try {
					const res = await runButton(op as Op, id);
					await ctx.answer(res.length < 190 ? res : undefined);
					await ctx.edit(`${tg.escapeHtml(ctx.originalText)}\n\n<i>${tg.escapeHtml(res)}</i>`);
				} catch (e) {
					await ctx.answer('No se pudo: ' + (e instanceof Error ? e.message : e));
				}
			}
		});
	}
	if (integrations.haNotify()) {
		ha.listenNotificationActions((action) => {
			const m = /^VIDA_(DONE|SNOOZE|TOMORROW|HABIT)_(.+)$/.exec(action);
			if (!m) return;
			runButton(m[1].toLowerCase() as Op, m[2])
				.then((res) => console.log('[avisos]', res))
				.catch((e) => console.error('[avisos]', e));
		});
	}
}

export function saveNotifySettings(s: { channels?: Channel[]; hour?: string; lists?: string[] | null; enabled?: boolean; quiet?: Quiet }) {
	if (s.quiet && HM.test(s.quiet.from) && HM.test(s.quiet.to)) setSetting('notify.quiet', JSON.stringify({ enabled: !!s.quiet.enabled, from: s.quiet.from, to: s.quiet.to }));
	if (s.channels) {
		setSetting('notify.channels', JSON.stringify(s.channels.filter((c) => c === 'telegram' || c === 'ha' || c === 'speaker')));
		if (availableChannels().includes('app')) setSetting('notify.app', s.channels.includes('app') ? '1' : '0');
	}
	if (s.hour && /^\d{2}:\d{2}$/.test(s.hour)) setSetting('reminders.hour', s.hour);
	if (s.lists !== undefined) setSetting('reminders.lists', s.lists === null ? '' : JSON.stringify(s.lists.filter((x) => x.startsWith('todo.'))));
	if (s.enabled !== undefined) setSetting('reminders.enabled', s.enabled ? '1' : '0');
}
