// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg, str } from '#lib/server/http.ts';
import { act, cancelSnooze, markAllRead, markRead, markUnread, mute, snooze, unmute } from '#lib/server/inbox.ts';
import { unreadCount } from '#lib/server/notices.ts';
import { isKind, type SnoozeOp } from '#lib/notices.ts';

// Lo que se hace desde la bandeja (y el service worker, al tocar una notificación)
export async function POST({ request }) {
	const b = await body<{ op?: string; id?: number; action?: string; when?: string; kind?: string; days?: number | null }>(request);
	const id = Number(b.id);
	let text: string | undefined;
	try {
		if (b.op === 'readAll') markAllRead(id || 0);
		else if (b.op === 'mute' || b.op === 'unmute') {
			if (!isKind(b.kind)) error(400, 'No conozco ese tipo de aviso');
			if (b.op === 'mute') mute(b.kind, b.days === 7 ? 7 : null);
			else unmute(b.kind);
		} else if (!Number.isSafeInteger(id)) error(400, 'Falta el aviso');
		else if (b.op === 'read') markRead(id);
		else if (b.op === 'unread') markUnread(id);
		else if (b.op === 'act') text = await act(id, str(b.action, 20));
		else if (b.op === 'snooze') text = await snooze(id, str(b.when, 10) as SnoozeOp);
		else if (b.op === 'cancel') cancelSnooze(id);
		else error(400, 'Acción desconocida');
	} catch (e) {
		if (e && typeof e === 'object' && 'status' in e) throw e;
		error(400, errMsg(e));
	}
	return json({ text, unread: unreadCount() });
}
