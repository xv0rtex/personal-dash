// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Google Calendar por REST (sin googleapis, que pesa mucho).
import { randomBytes } from 'node:crypto';
import { config } from '../config';
import { deleteSetting, getSetting, setSetting } from '../db';
import { cached, fetchJson, invalidate } from '../cache';
import { addDays, localISO, localToDate, TZ } from '#lib/time.ts';

const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.readonly'];
const redirectUri = () => `${config.origin}/api/google/callback`;
// Sobrescribibles solo para pruebas locales
const API = process.env.GOOGLE_API_BASE || 'https://www.googleapis.com/calendar/v3';
const TOKEN_URL = process.env.GOOGLE_OAUTH_TOKEN_URL || 'https://oauth2.googleapis.com/token';

export type CalEvent = {
	id: string;
	calendarId: string;
	calendarName: string;
	color: string | null;
	title: string;
	location: string | null;
	description: string | null;
	allDay: boolean;
	start: string; // ISO con offset, o YYYY-MM-DD si es de día completo
	end: string;
	htmlLink: string | null;
	recurringEventId: string | null;
};

export const isConnected = () => !!getSetting('google.refreshToken');

/**
 * El refresh token de Google, cifrado con ENCRYPTION_KEY si la hay (auditoría M6): con la base de
 * datos sola (una copia, un backup) no se lee tu calendario. Si no hay clave, como antes.
 */
async function storeRefresh(token: string) {
	const { encrypt, encryptionReady } = await import('../secret');
	setSetting('google.refreshToken', encryptionReady() ? encrypt(token, 'google.refreshToken') : token);
}
async function readRefresh(): Promise<string | null> {
	const v = getSetting('google.refreshToken');
	if (!v) return null;
	const { decrypt, encrypt, encryptionReady } = await import('../secret');
	if (v.startsWith('v1:')) return decrypt(v, 'google.refreshToken');
	// Guardado en claro (de antes): se cifra en cuanto se usa
	if (encryptionReady()) setSetting('google.refreshToken', encrypt(v, 'google.refreshToken'));
	return v;
}

export function authUrl(): { url: string; state: string } {
	const state = randomBytes(16).toString('base64url');
	const params = new URLSearchParams({
		client_id: config.googleClientId,
		redirect_uri: redirectUri(),
		response_type: 'code',
		scope: SCOPES.join(' '),
		access_type: 'offline',
		prompt: 'consent',
		include_granted_scopes: 'true',
		state
	});
	return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}`, state };
}

export async function exchangeCode(code: string) {
	const tok = await fetchJson<{ access_token: string; refresh_token?: string; expires_in: number }>(
		TOKEN_URL,
		{
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				code,
				client_id: config.googleClientId,
				client_secret: config.googleClientSecret,
				redirect_uri: redirectUri(),
				grant_type: 'authorization_code'
			})
		}
	);
	if (!tok.refresh_token) throw new Error('Google no devolvió refresh_token. Revoca el acceso y repite.');
	await storeRefresh(tok.refresh_token);
	accessToken = { token: tok.access_token, expires: Date.now() + (tok.expires_in - 60) * 1000 };
	invalidate('google:');
}

export function disconnect() {
	deleteSetting('google.refreshToken');
	accessToken = null;
	invalidate('google:');
}

let accessToken: { token: string; expires: number } | null = null;

let refreshing: Promise<string> | null = null;

/** Un token válido. Si hacen falta varios a la vez, se renueva una sola vez (sin carreras) */
async function token(): Promise<string> {
	if (accessToken && accessToken.expires > Date.now()) return accessToken.token;
	refreshing ??= refreshAccess().finally(() => (refreshing = null));
	return refreshing;
}

async function refreshAccess(): Promise<string> {
	const refresh = await readRefresh();
	if (!refresh) throw new Error('Google Calendar no está conectado');
	let tok: { access_token: string; expires_in: number };
	try {
		tok = await fetchJson<{ access_token: string; expires_in: number }>(TOKEN_URL, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({
				refresh_token: refresh,
				client_id: config.googleClientId,
				client_secret: config.googleClientSecret,
				grant_type: 'refresh_token'
			})
		});
	} catch (e) {
		// Google ya no acepta el permiso (caducado o revocado): no sirve reintentar. Te avisa una vez.
		if (/invalid_grant/.test(e instanceof Error ? e.message : String(e))) {
			const { once, send } = await import('../notify');
			if (once(`google-invalid-grant:${new Date().toISOString().slice(0, 10)}`))
				await send({ kind: 'seguridad', group: 'google', title: 'Google Calendar se ha desconectado', body: 'Google ya no acepta el permiso del dashboard. Vuelve a conectarlo en Ajustes › Integraciones.', path: '/ajustes/integraciones' }).catch(() => {});
			throw new Error('Google ya no acepta el permiso: vuelve a conectarlo en Ajustes › Integraciones');
		}
		throw e;
	}
	accessToken = { token: tok.access_token, expires: Date.now() + (tok.expires_in - 60) * 1000 };
	return accessToken.token;
}

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
	const t = await token();
	const res = await fetch(API + path, {
		...init,
		headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json', ...(init.headers ?? {}) }
	});
	if (res.status === 204) return undefined as T;
	if (!res.ok) throw new Error(`Google ${res.status}: ${(await res.text()).slice(0, 200)}`);
	return (await res.json()) as T;
}

export type GEvent = {
	id: string;
	status: string;
	summary?: string;
	location?: string;
	description?: string;
	htmlLink?: string;
	colorId?: string;
	recurringEventId?: string;
	recurrence?: string[];
	start: { date?: string; dateTime?: string };
	end: { date?: string; dateTime?: string };
};

export async function calendarMeta(): Promise<Map<string, { name: string; color: string | null; writable: boolean; primary: boolean }>> {
	return cached('google:calendars', 60 * 60_000, async () => {
		const list = await api<{
			items: { id: string; summary: string; backgroundColor?: string; primary?: boolean; accessRole: string }[];
		}>('/users/me/calendarList?minAccessRole=reader');
		const map = new Map<string, { name: string; color: string | null; writable: boolean; primary: boolean }>();
		for (const c of list.items) {
			const v = {
				name: c.summary,
				color: c.backgroundColor ?? null,
				writable: c.accessRole === 'owner' || c.accessRole === 'writer',
				primary: !!c.primary
			};
			map.set(c.id, v);
			if (c.primary) map.set('primary', v);
		}
		return map;
	});
}

/** Eventos entre dos fechas locales (incluidas) de los calendarios indicados. */
export async function listEvents(
	fromIso: string,
	toIso: string,
	calendars: string[] = agendaCalendars()
): Promise<CalEvent[]> {
	return cached(`google:events:${fromIso}:${toIso}:${calendars.join('|')}`, 2 * 60_000, async () => {
		const meta = await calendarMeta();
		const timeMin = localToDate(fromIso, '00:00').toISOString();
		const timeMax = localToDate(addDays(toIso, 1), '00:00').toISOString();
		const all = await Promise.all(
			calendars.map(async (calId) => {
				const params = new URLSearchParams({
					timeMin,
					timeMax,
					singleEvents: 'true',
					orderBy: 'startTime',
					maxResults: '250',
					timeZone: TZ
				});
				const r = await api<{ items: GEvent[] }>(`/calendars/${encodeURIComponent(calId)}/events?${params}`);
				const m = meta.get(calId);
				return r.items
					.filter((e) => e.status !== 'cancelled')
					.map<CalEvent>((e) => ({
						id: e.id,
						calendarId: calId,
						calendarName: m?.name ?? calId,
						color: m?.color ?? null,
						title: e.summary ?? '(sin título)',
						location: e.location ?? null,
						description: e.description ?? null,
						allDay: !!e.start.date,
						start: e.start.dateTime ?? e.start.date!,
						end: e.end.dateTime ?? e.end.date!,
						htmlLink: e.htmlLink ?? null,
						recurringEventId: e.recurringEventId ?? null
					}));
			})
		);
		return all.flat().sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
	});
}

const sortKey = (e: CalEvent) => (e.allDay ? e.start + 'T00:00' : new Date(e.start).toISOString());

export type EventInput = {
	title: string;
	date: string; // YYYY-MM-DD
	start?: string; // HH:MM (sin = día completo)
	end?: string; // HH:MM
	endDate?: string; // para días completos de varios días
	location?: string;
	description?: string;
	calendarId?: string;
	recurrence?: string[]; // p. ej. ["RRULE:FREQ=WEEKLY;BYDAY=TU,TH"]
};

function toGoogle(input: EventInput) {
	const body: Record<string, unknown> = { summary: input.title };
	if (input.location !== undefined) body.location = input.location;
	if (input.description !== undefined) body.description = input.description;
	if (input.start) {
		const end = input.end ?? addMinutes(input.start, 60);
		const endDate = input.end && input.end <= input.start ? addDays(input.date, 1) : input.date;
		body.start = { dateTime: localISO(input.date, input.start), timeZone: TZ };
		body.end = { dateTime: localISO(endDate, end), timeZone: TZ };
	} else {
		body.start = { date: input.date };
		body.end = { date: addDays(input.endDate ?? input.date, 1) };
	}
	if (input.recurrence?.length) body.recurrence = input.recurrence;
	return body;
}

function addMinutes(hhmm: string, n: number) {
	const [h, m] = hhmm.split(':').map(Number);
	const t = Math.min(23 * 60 + 59, h * 60 + m + n);
	return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/** El calendario donde va un evento si no dices otro (el primero de GOOGLE_CALENDAR_IDS). */
export const defaultCalendarId = () => config.googleCalendars[0] || 'primary';

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

/** Calendarios donde se pueden crear eventos, con el predeterminado marcado (para elegir al crear). */
export async function eventCalendars() {
	const meta = await calendarMeta();
	const def = defaultCalendarId();
	const defId = def === 'primary' ? ([...meta.entries()].find(([id, c]) => c.primary && id !== 'primary')?.[0] ?? def) : def;
	const trips = getSetting('trips.calendarId'); // el de traslados va por su cuenta
	const list = [...meta.entries()]
		.filter(([id, c]) => c.writable && id !== 'primary' && id !== trips)
		.map(([id, c]) => ({ id, name: c.name, color: c.color, primary: c.primary }))
		.sort((a, b) => Number(b.id === defId) - Number(a.id === defId) || a.name.localeCompare(b.name, 'es'));
	return { calendars: list, defaultId: defId };
}

/** El id real de un calendario por su id o su nombre («WORK», «uni»…). Sin nada, el predeterminado. */
export async function resolveCalendar(nameOrId?: string | null): Promise<string> {
	const q = (nameOrId ?? '').trim();
	const { calendars, defaultId } = await eventCalendars();
	if (!q) return defaultId;
	if (q === 'primary') return calendars.find((c) => c.primary)?.id ?? 'primary';
	const exact = calendars.find((c) => c.id === q) ?? calendars.find((c) => norm(c.name) === norm(q));
	const loose = exact ?? calendars.filter((c) => norm(c.name).includes(norm(q)));
	if (!Array.isArray(loose)) return loose.id;
	if (loose.length === 1) return loose[0].id;
	throw new Error(
		`${loose.length ? 'Hay varios calendarios que encajan con' : 'No tienes ningún calendario en el que se pueda escribir que se llame'} «${q}». Los que hay: ${calendars.map((c) => c.name).join(', ')}`
	);
}

/** Pasa un evento a otro calendario (mantiene el id). */
export async function moveEvent(fromCalendarId: string, id: string, toCalendarId: string) {
	await api(`/calendars/${encodeURIComponent(fromCalendarId)}/events/${encodeURIComponent(id)}/move?destination=${encodeURIComponent(toCalendarId)}`, { method: 'POST' });
	invalidate('google:events');
}

export async function createEvent(input: EventInput): Promise<{ id: string; calendarId: string }> {
	const calId = input.calendarId || defaultCalendarId();
	const e = await api<GEvent>(`/calendars/${encodeURIComponent(calId)}/events`, {
		method: 'POST',
		body: JSON.stringify(toGoogle(input))
	});
	invalidate('google:events');
	return { id: e.id, calendarId: calId };
}

export async function updateEvent(calendarId: string, id: string, input: Partial<EventInput> & { date: string }) {
	const body = toGoogle({ title: input.title ?? '', ...input } as EventInput);
	if (input.title === undefined) delete body.summary;
	await api(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		body: JSON.stringify(body)
	});
	invalidate('google:events');
}

/** PATCH con el formato nativo de Google (lo usa "deshacer"). */
export async function updateEventRaw(calendarId: string, id: string, body: Record<string, unknown>) {
	await api(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`, {
		method: 'PATCH',
		body: JSON.stringify(body)
	});
	invalidate('google:events');
}

export async function getEvent(calendarId: string, id: string): Promise<GEvent> {
	return api<GEvent>(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`);
}

export async function deleteEvent(calendarId: string, id: string) {
	await api(`/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(id)}`, {
		method: 'DELETE'
	});
	invalidate('google:events');
}

/** Crea un evento con el formato nativo de Google. */
export async function insertEventRaw(calendarId: string, body: Record<string, unknown>): Promise<string> {
	const e = await api<GEvent>(`/calendars/${encodeURIComponent(calendarId)}/events`, { method: 'POST', body: JSON.stringify(body) });
	invalidate('google:events');
	return e.id;
}

export type GRawEvent = GEvent & {
	iCalUID?: string;
	sequence?: number;
	originalStartTime?: { date?: string; dateTime?: string };
};

/** Todos los eventos de un calendario tal cual (series sin expandir, también los borrados). */
export async function listRawAll(calendarId: string): Promise<GRawEvent[]> {
	const out: GRawEvent[] = [];
	let page: string | undefined;
	do {
		const q = new URLSearchParams({ maxResults: '2500', showDeleted: 'true', singleEvents: 'false' });
		if (page) q.set('pageToken', page);
		const r = await api<{ items?: GRawEvent[]; nextPageToken?: string }>(`/calendars/${encodeURIComponent(calendarId)}/events?${q}`);
		out.push(...(r.items ?? []));
		page = r.nextPageToken;
	} while (page && out.length < 50_000);
	return out;
}

/** Importa un evento con su UID de iCalendar (si ya existe uno con ese UID, Google lo actualiza). */
export async function importEvent(calendarId: string, body: Record<string, unknown>): Promise<GRawEvent> {
	const e = await api<GRawEvent>(`/calendars/${encodeURIComponent(calendarId)}/events/import`, { method: 'POST', body: JSON.stringify(body) });
	invalidate('google:events');
	return e;
}

/** Recrea un evento borrado (para "Deshacer"). */
export async function restoreEvent(calendarId: string, raw: GEvent) {
	const { id: _id, status: _s, htmlLink: _h, ...rest } = raw;
	await api(`/calendars/${encodeURIComponent(calendarId)}/events`, {
		method: 'POST',
		body: JSON.stringify(rest)
	});
	invalidate('google:events');
}

export async function listCalendars() {
	const meta = await calendarMeta();
	return config.googleCalendars.map((id) => ({ id, name: meta.get(id)?.name ?? id }));
}

/** Calendarios en los que puedes escribir (para elegir el de traslados). */
export async function writableCalendars() {
	const meta = await calendarMeta();
	return [...meta.entries()]
		.filter(([id, c]) => c.writable && id !== 'primary')
		.map(([id, c]) => ({ id, name: c.name, primary: c.primary }));
}

/** Calendarios de la agenda: los del .env, sin el de traslados (que tiene su propia tarjeta). */
export function agendaCalendars(): string[] {
	const trips = getSetting('trips.calendarId');
	return [...new Set(config.googleCalendars)].filter((id) => id !== trips);
}

/** Todos los calendarios de la cuenta, también los de solo lectura (p. ej. el de la uni). */
export async function allCalendars() {
	const meta = await calendarMeta();
	return [...meta.entries()]
		.filter(([id]) => id !== 'primary')
		.map(([id, c]) => ({ id, name: c.name, color: c.color, primary: c.primary, writable: c.writable }));
}
