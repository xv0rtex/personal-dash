// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { getMessage, mailAction, parseRef, type MailAction } from '#lib/server/mail.ts';
import { markImportant, PRIORITIES, setPriority, type Priority } from '#lib/server/mail-labels.ts';
import { invalidate } from '#lib/server/cache.ts';
import { body, errMsg } from '#lib/server/http.ts';

export async function GET({ params }) {
	if (!parseRef(params.ref)) error(400, 'Correo no válido');
	try {
		const msg = await getMessage(params.ref);
		// Abrirlo es leerlo
		if (!msg.seen) {
			await mailAction(params.ref, 'read');
			msg.seen = true;
		}
		return json(msg);
	} catch (e) {
		error(502, errMsg(e));
	}
}

const ACTIONS: MailAction[] = ['read', 'unread', 'flag', 'unflag', 'archive', 'trash'];

export async function POST({ params, request }) {
	const b = await body<{ action?: string }>(request);
	const r = parseRef(params.ref);
	if (!r) error(400, 'Correo no válido');
	// Importante o no, a mano: manda sobre lo que diga la clasificación automática
	if (b.action === 'important' || b.action === 'notimportant') {
		try {
			const msg = await getMessage(params.ref);
			markImportant(r.account, msg.mid, b.action === 'important');
			invalidate('mail:list:');
		} catch (e) {
			error(502, errMsg(e));
		}
		return json({ ok: true });
	}
	// Prioridad a mano: urgent, important, normal o low
	if (typeof b.action === 'string' && b.action.startsWith('priority:')) {
		const p = b.action.slice(9);
		if (!(PRIORITIES as readonly string[]).includes(p)) error(400, 'Prioridad no válida');
		try {
			const msg = await getMessage(params.ref);
			setPriority(r.account, msg.mid, p as Priority);
			invalidate('mail:list:');
		} catch (e) {
			error(502, errMsg(e));
		}
		return json({ ok: true });
	}
	if (!ACTIONS.includes(b.action as MailAction)) error(400, 'Acción no válida');
	try {
		await mailAction(params.ref, b.action as MailAction);
	} catch (e) {
		error(502, errMsg(e));
	}
	return json({ ok: true });
}
