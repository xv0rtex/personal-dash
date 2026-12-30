// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Ayudas para /api/v1 (apps propias con token): respuestas siempre en JSON y permisos.
import { isHttpError, json, type RequestEvent } from '@sveltejs/kit';
import type { Scope } from './apitokens';
import { todoLists } from './reminders';
import { addDays, localParts } from '#lib/time.ts';
import { dueInstant, reminderHour } from './notify';

export class ApiError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

/** Envuelve un endpoint: comprueba el permiso y convierte cualquier fallo en {error}. */
export function v1(scope: Scope | null, fn: (ev: RequestEvent) => Promise<unknown> | unknown) {
	return async (ev: RequestEvent) => {
		const tok = ev.locals.apiToken;
		if (!tok) return json({ error: 'Falta el token' }, { status: 401 });
		if (scope && !tok.scopes.includes(scope)) return json({ error: `Este token no tiene permiso de ${scope}` }, { status: 403 });
		try {
			const out = await fn(ev);
			return out instanceof Response ? out : json(out ?? { ok: true });
		} catch (e) {
			if (e instanceof ApiError) return json({ error: e.message }, { status: e.status });
			if (isHttpError(e)) return json({ error: e.body.message }, { status: e.status });
			console.error('[api/v1]', e);
			return json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
		}
	};
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
	try {
		const b = await request.json();
		if (!b || typeof b !== 'object' || Array.isArray(b)) throw new Error();
		return b as Record<string, unknown>;
	} catch {
		throw new ApiError(400, 'JSON no válido');
	}
}

export const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// ---- Recordatorios ------------------------------------------------

export type Reminder = {
	list: string;
	list_name: string;
	uid: string;
	summary: string;
	description: string | null;
	/** YYYY-MM-DD o YYYY-MM-DDTHH:MM */
	due: string | null;
	/** Momento del aviso en ISO (los de solo día, a la hora por defecto) */
	due_at: string | null;
	has_time: boolean;
	overdue: boolean;
	today: boolean;
};

/** Pendientes de todas las listas, por fecha. */
export function openReminders(): { lists: { id: string; name: string }[]; items: Reminder[] } {
	const lists = todoLists();
	const now = Date.now();
	const today = localParts().date;
	const items: Reminder[] = [];
	for (const l of lists)
		for (const i of l.items) {
			if (i.status !== 'needs_action') continue;
			const at = i.due ? dueInstant(i.due) : null;
			const valid = at && !Number.isNaN(at.getTime());
			const day = i.due ? (i.due.length > 10 && valid ? localParts(at!).date : i.due.slice(0, 10)) : null;
			items.push({
				list: l.entityId,
				list_name: l.name,
				uid: i.uid,
				summary: i.summary,
				description: i.description,
				due: i.due,
				due_at: valid ? at!.toISOString() : null,
				has_time: !!i.due && i.due.length > 10,
				overdue: !!day && (i.due!.length > 10 && valid ? at!.getTime() < now : day < today),
				today: day === today
			});
		}
	items.sort((a, b) => (a.due_at ?? '9').localeCompare(b.due_at ?? '9') || a.summary.localeCompare(b.summary));
	return { lists: lists.map((l) => ({ id: l.entityId, name: l.name })), items };
}

/** «1h», «tomorrow» o una fecha (YYYY-MM-DD o YYYY-MM-DDTHH:MM) → cuándo avisar. */
export function snoozeTo(v: string): string {
	const pad = (n: number) => String(n).padStart(2, '0');
	if (v === '1h') {
		const p = localParts(new Date(Date.now() + 60 * 60_000));
		return `${p.date}T${pad(p.hour)}:${pad(p.minute)}`;
	}
	if (v === 'tomorrow') return `${addDays(localParts().date, 1)}T${reminderHour()}`;
	if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v)) return v;
	throw new ApiError(400, 'snooze: usa "1h", "tomorrow" o una fecha YYYY-MM-DD[THH:MM]');
}
