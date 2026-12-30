// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Home Assistant: entidades de casa y notificaciones.
import { config } from '../config';
import { cached, fetchJson, invalidate } from '../cache';

export type HaEntity = {
	entityId: string;
	name: string;
	domain: string;
	state: string;
	display: string;
	on: boolean;
	actionable: boolean;
};

type HaState = { entity_id: string; state: string; attributes: Record<string, unknown> };

async function ha<T>(path: string, init: RequestInit = {}): Promise<T> {
	return fetchJson<T>(config.haUrl + path, {
		...init,
		headers: {
			authorization: `Bearer ${config.haToken}`,
			'content-type': 'application/json',
			...(init.headers ?? {})
		}
	});
}

async function states(): Promise<HaState[]> {
	return cached('ha:states', 15_000, () => ha<HaState[]>('/api/states'));
}

/** Todas las entidades con sus atributos (para quien necesite mirar más que on/off). */
export async function rawStates(): Promise<HaState[]> {
	return states();
}

/** ¿Existe esta acción en Home Assistant? (p. ej. notify.alexa_media, que crea Alexa Media Player) */
export async function hasService(domain: string, service: string): Promise<boolean> {
	const list = await cached('ha:services', 60_000, () => ha<{ domain: string; services: Record<string, unknown> }[]>('/api/services'));
	return !!list.find((d) => d.domain === domain)?.services?.[service];
}

/** El estado de una entidad (null si no existe). */
export async function stateOf(entityId: string): Promise<{ state: string; attributes: Record<string, unknown> } | null> {
	const s = (await states()).find((x) => x.entity_id === entityId);
	return s ? { state: s.state, attributes: s.attributes } : null;
}

export async function callService(domain: string, service: string, data: Record<string, unknown>, returnResponse = false) {
	const q = returnResponse ? '?return_response' : '';
	try {
		const r = await ha<unknown>(`/api/services/${domain}/${service}${q}`, {
			method: 'POST',
			body: JSON.stringify(data)
		});
		return r;
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		// HA responde 500 genérico cuando rechaza la acción (p. ej. un campo que la lista no admite)
		if (/^500\b/.test(msg)) throw new Error(`Home Assistant ha rechazado ${domain}.${service}. Mira el registro de HA (Ajustes › Sistema › Registros) para ver el motivo.`);
		throw e;
	} finally {
		invalidate('ha:');
	}
}

// ---- Listas To-do ---------------------------------------------------------
type OldList = { id: string; name: string; items: { uid: string; summary: string; done: boolean; due: string | null; description: string | null }[] };

/**
 * Las listas To-do, tal cual: solo para traer los recordatorios al dashboard (reminders-import.ts).
 * `missing`: las que HA conoce pero no puede leer ahora. Falla si HA aún está arrancando.
 */
export async function readTodoLists(): Promise<{ lists: OldList[]; missing: string[] }> {
	const { state } = await ha<{ state?: string }>('/api/config');
	if (state !== 'RUNNING') throw new Error('Home Assistant todavía está arrancando');
	const nameOf = (s: HaState) => String(s.attributes.friendly_name ?? s.entity_id).trim();
	// La «Lista de la compra» la crea Home Assistant por defecto y no se puede borrar: nunca se ha usado
	const all = (await ha<HaState[]>('/api/states')).filter(
		(s) => s.entity_id.startsWith('todo.') && s.entity_id !== 'todo.shopping_list' && !/^(lista de la compra|shopping list)$/i.test(nameOf(s))
	);
	const live = all.filter((s) => s.state !== 'unavailable');
	const res = live.length
		? (
				await ha<{ service_response: Record<string, { items: Record<string, unknown>[] }> }>('/api/services/todo/get_items?return_response', {
					method: 'POST',
					body: JSON.stringify({ entity_id: live.map((l) => l.entity_id) })
				})
			).service_response
		: {};
	const lists: OldList[] = [];
	const missing: string[] = [];
	for (const l of all) {
		const items = res[l.entity_id]?.items;
		if (!items) missing.push(nameOf(l));
		else
			lists.push({
				id: l.entity_id,
				name: nameOf(l),
				items: items.map((i) => ({
					uid: i.uid ? String(i.uid) : '',
					summary: String(i.summary ?? ''),
					done: i.status === 'completed',
					due: (i.due as string) ?? null,
					description: (i.description as string) || null
				}))
			});
	}
	return { lists, missing };
}

// ---- Casa -----------------------------------------------------------------
const ACTIONABLE = new Set(['light', 'switch', 'fan', 'input_boolean', 'scene', 'script', 'cover', 'media_player']);

function toEntity(s: HaState): HaEntity {
	const domain = s.entity_id.split('.')[0];
	const unit = (s.attributes.unit_of_measurement as string) ?? '';
	let display = s.state;
	if (domain === 'light' && s.state === 'on' && typeof s.attributes.brightness === 'number') {
		display = `${Math.round(((s.attributes.brightness as number) / 255) * 100)} %`;
	} else if (s.state === 'on') display = 'Encendido';
	else if (s.state === 'off') display = 'Apagado';
	else if (s.state === 'open') display = 'Abierto';
	else if (s.state === 'closed') display = 'Cerrado';
	else if (s.state === 'unavailable') display = 'No disponible';
	else if (domain === 'scene' || domain === 'script') display = 'Ejecutar';
	else if (unit) display = `${s.state.replace('.', ',')} ${unit}`;
	return {
		entityId: s.entity_id,
		name: String(s.attributes.friendly_name ?? s.entity_id),
		domain,
		state: s.state,
		display,
		on: s.state === 'on' || s.state === 'open' || s.state === 'opening' || s.state === 'playing',
		actionable: ACTIONABLE.has(domain)
	};
}

export async function entities(): Promise<HaEntity[]> {
	if (config.haEntities.length === 0) return [];
	const all = await states();
	return config.haEntities
		.map((id) => all.find((s) => s.entity_id === id))
		.filter((s): s is HaState => !!s)
		.map(toEntity);
}

export async function toggleEntity(entityId: string) {
	if (!config.haEntities.includes(entityId)) throw new Error('Entidad no permitida');
	const domain = entityId.split('.')[0];
	if (domain === 'scene') return callService('scene', 'turn_on', { entity_id: entityId });
	if (domain === 'script') return callService('script', 'turn_on', { entity_id: entityId });
	return callService('homeassistant', 'toggle', { entity_id: entityId });
}

/**
 * Enciende o apaga (no "alterna", para que dos toques seguidos no se pisen) y espera
 * a que HA refleje el cambio: muchas luces tardan un momento en informar su estado.
 */
export async function setEntity(entityId: string, on: boolean): Promise<HaEntity | null> {
	if (!config.haEntities.includes(entityId)) throw new Error('Entidad no permitida');
	const domain = entityId.split('.')[0];
	if (domain === 'scene' || domain === 'script') {
		await callService(domain, 'turn_on', { entity_id: entityId });
		return null;
	}
	if (domain === 'cover') await callService('cover', on ? 'open_cover' : 'close_cover', { entity_id: entityId });
	else if (domain === 'media_player') await callService('media_player', on ? 'media_play' : 'media_pause', { entity_id: entityId });
	else await callService('homeassistant', on ? 'turn_on' : 'turn_off', { entity_id: entityId });

	let last: HaState | null = null;
	for (let i = 0; i < 12; i++) {
		last = await ha<HaState>(`/api/states/${encodeURIComponent(entityId)}`).catch(() => last);
		if (last && toEntity(last).on === on) break;
		await new Promise((r) => setTimeout(r, 250));
	}
	invalidate('ha:');
	return last ? toEntity(last) : null;
}

export async function sensorValue(entityId: string): Promise<number | null> {
	const s = (await states()).find((x) => x.entity_id === entityId);
	const v = s ? Number(s.state) : NaN;
	return Number.isFinite(v) ? v : null;
}

// ---- Notificaciones -------------------------------------------------------
export type HaNotifyAction = { action: string; title: string };

/** La versión de Home Assistant («2026.10.1») */
export const haVersion = () => cached('haversion', 60_000, async () => String((await ha<{ version?: string }>('/api/config')).version ?? ''));

/** Manda a la app de HA justo lo que se le pasa */
export async function rawNotify(payload: Record<string, unknown>) {
	const [domain, service] = config.haNotifyService.includes('.') ? config.haNotifyService.split('.') : ['notify', config.haNotifyService];
	await callService(domain, service, payload);
}

/** Notificación a la app de HA. Con `actions`, salen botones en la notificación. */
export async function notify(title: string, message: string, opts: { actions?: HaNotifyAction[]; url?: string; tag?: string } = {}) {
	if (!config.haNotifyService) return;
	const data: Record<string, unknown> = {};
	if (opts.actions?.length) data.actions = opts.actions;
	if (opts.url) {
		data.url = opts.url; // iOS
		data.clickAction = opts.url; // Android
	}
	if (opts.tag) data.tag = opts.tag;
	await rawNotify(Object.keys(data).length ? { title, message, data } : { title, message });
}

// ---- Botones de las notificaciones (WebSocket de HA) ---------------------
// Cuando pulsas un botón de una notificación, la app de HA lanza el evento
// mobile_app_notification_action. Lo escuchamos por WebSocket.
const wsState = globalThis as unknown as { __vidaHaWs?: { stop: () => void } };

export function listenNotificationActions(onAction: (action: string) => void) {
	if (wsState.__vidaHaWs || typeof WebSocket === 'undefined') return;
	let ws: WebSocket | null = null;
	let stopped = false;
	let retry = 2_000;
	let timer: NodeJS.Timeout | null = null;

	const connect = () => {
		if (stopped) return;
		const url = config.haUrl.replace(/^http/, 'ws') + '/api/websocket';
		try {
			ws = new WebSocket(url);
		} catch {
			return schedule();
		}
		ws.onmessage = (ev) => {
			let msg: { type: string; event?: { data?: { action?: string } } };
			try {
				msg = JSON.parse(String(ev.data));
			} catch {
				return;
			}
			if (msg.type === 'auth_required') ws?.send(JSON.stringify({ type: 'auth', access_token: config.haToken }));
			else if (msg.type === 'auth_ok') {
				retry = 2_000;
				ws?.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'mobile_app_notification_action' }));
			} else if (msg.type === 'auth_invalid') {
				console.error('[ha] token no válido para el WebSocket');
				stopped = true;
				ws?.close();
			} else if (msg.type === 'event' && msg.event?.data?.action) onAction(msg.event.data.action);
		};
		ws.onclose = () => schedule();
		ws.onerror = () => {
			/* onclose reintenta */
		};
	};
	const schedule = () => {
		if (stopped || timer) return;
		timer = setTimeout(() => {
			timer = null;
			connect();
		}, retry);
		retry = Math.min(retry * 2, 5 * 60_000);
	};
	wsState.__vidaHaWs = {
		stop: () => {
			stopped = true;
			ws?.close();
		}
	};
	connect();
}
