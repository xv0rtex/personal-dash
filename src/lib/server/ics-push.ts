// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Subir un .ics a un calendario de Google (POST /api/v1/push, token con el permiso «push»).
// Pensado para la agenda del trabajo: Outlook exporta un .ics, lo subes tal cual y aquí:
//  - lo que ya estaba (mismo UID) no se toca, salvo que venga una versión más nueva (SEQUENCE)
//  - lo nuevo se crea con events.import (Google guarda el UID, así no se duplica nunca)
//  - lo cancelado que ya estaba, se borra
//  - lo que borraste tú en Google no vuelve a aparecer
// Las zonas horarias de Outlook («Romance Standard Time», «(UTC+01:00) Bruselas, Madrid…») se
// traducen a las de verdad (Europe/Madrid…).
import { config } from './config';
import * as google from './integrations/google';

// ---- Leer el .ics --------------------------------------------------------------------

type Prop = { name: string; params: Record<string, string>; value: string };
type VEvent = Prop[];

function unfold(text: string): string[] {
	return text
		.replace(/^﻿/, '')
		.replace(/\r\n/g, '\n')
		.replace(/\r/g, '\n')
		.replace(/\n[ \t]/g, '')
		.split('\n');
}

function parseLine(line: string): Prop | null {
	// NOMBRE;PARAM=valor;PARAM="valor:con:dos puntos":VALOR
	let i = 0;
	let inQ = false;
	for (; i < line.length; i++) {
		const c = line[i];
		if (c === '"') inQ = !inQ;
		else if (c === ':' && !inQ) break;
	}
	if (i >= line.length) return null;
	const head = line.slice(0, i);
	const value = line.slice(i + 1);
	const parts: string[] = [];
	let cur = '';
	inQ = false;
	for (const c of head) {
		if (c === '"') inQ = !inQ;
		if (c === ';' && !inQ) {
			parts.push(cur);
			cur = '';
		} else cur += c;
	}
	parts.push(cur);
	const params: Record<string, string> = {};
	for (const p of parts.slice(1)) {
		const eq = p.indexOf('=');
		if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
	}
	return { name: parts[0].toUpperCase(), params, value };
}

function events(text: string): { list: VEvent[]; calTz: string | null; method: string } {
	const list: VEvent[] = [];
	let cur: VEvent | null = null;
	let depth = 0;
	let calTz: string | null = null;
	let method = '';
	for (const raw of unfold(text)) {
		if (!raw.trim()) continue;
		const p = parseLine(raw);
		if (!p) continue;
		if (p.name === 'BEGIN') {
			if (p.value.toUpperCase() === 'VEVENT' && !cur) {
				cur = [];
				depth = 0;
			} else if (cur) depth++;
			continue;
		}
		if (p.name === 'END') {
			if (cur && p.value.toUpperCase() === 'VEVENT' && depth === 0) {
				list.push(cur);
				cur = null;
			} else if (cur) depth--;
			continue;
		}
		if (cur) {
			if (depth === 0) cur.push(p); // lo de dentro de VALARM no
		} else if (p.name === 'X-WR-TIMEZONE') calTz = p.value.trim();
		else if (p.name === 'METHOD') method = p.value.trim().toUpperCase();
	}
	return { list, calTz, method };
}

const unescape = (s: string) => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
const get = (ev: VEvent, name: string) => ev.find((p) => p.name === name);
const all = (ev: VEvent, name: string) => ev.filter((p) => p.name === name);

// ---- Zonas horarias -------------------------------------------------------------------

const WINDOWS_TZ: Record<string, string> = {
	'romance standard time': 'Europe/Madrid',
	'w. europe standard time': 'Europe/Berlin',
	'central europe standard time': 'Europe/Budapest',
	'central european standard time': 'Europe/Warsaw',
	'gmt standard time': 'Europe/London',
	'greenwich standard time': 'Atlantic/Reykjavik',
	'e. europe standard time': 'Europe/Chisinau',
	'fle standard time': 'Europe/Kyiv',
	'gtb standard time': 'Europe/Bucharest',
	'morocco standard time': 'Africa/Casablanca',
	'eastern standard time': 'America/New_York',
	'central standard time': 'America/Chicago',
	'mountain standard time': 'America/Denver',
	'pacific standard time': 'America/Los_Angeles',
	'india standard time': 'Asia/Kolkata',
	'china standard time': 'Asia/Shanghai',
	'tokyo standard time': 'Asia/Tokyo',
	'sa pacific standard time': 'America/Bogota',
	'argentina standard time': 'America/Argentina/Buenos_Aires',
	'e. south america standard time': 'America/Sao_Paulo',
	'mexico standard time': 'America/Mexico_City',
	'central standard time (mexico)': 'America/Mexico_City',
	utc: 'UTC',
	'coordinated universal time': 'UTC'
};

const validTz = (tz: string) => {
	try {
		new Intl.DateTimeFormat('en', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
};

const DEFAULT_TZ = () => (process.env.TZ && validTz(process.env.TZ) ? process.env.TZ : 'Europe/Madrid');

/** La zona de Outlook → la de verdad (o la de casa si no la conozco) */
export function ianaTz(tzid: string | undefined | null): string {
	if (!tzid) return DEFAULT_TZ();
	const t = tzid.trim().replace(/^\/+/, '');
	if (validTz(t)) return t;
	const w = WINDOWS_TZ[t.toLowerCase()];
	if (w) return w;
	// «(UTC+01:00) Bruselas, Copenhague, Madrid, París»
	if (/madrid|par[ií]s|bruselas|brussels|copenhag/i.test(t)) return 'Europe/Madrid';
	if (/amsterdam|berl[ií]n|roma|rome|viena|vienna|estocolmo|stockholm/i.test(t)) return 'Europe/Berlin';
	if (/londres|london|dubl[ií]n|lisboa|lisbon|edimburgo|edinburgh/i.test(t)) return 'Europe/London';
	if (/^\(?(utc|gmt)\)?$/i.test(t)) return 'UTC';
	return DEFAULT_TZ();
}

/** Hora local de una zona → instante (para comparar con lo que ya hay en Google) */
function zonedEpoch(y: number, mo: number, d: number, h: number, mi: number, s: number, tz: string): number {
	const guess = Date.UTC(y, mo - 1, d, h, mi, s);
	const off = (at: number) => {
		const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
			.formatToParts(at)
			.reduce<Record<string, string>>((a, x) => ((a[x.type] = x.value), a), {});
		return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - at;
	};
	const first = guess - off(guess);
	return guess - off(first);
}

type GTime = { date?: string; dateTime?: string; timeZone?: string };

/** Valor de fecha del .ics → como lo quiere Google, y el instante para comparar */
function toTime(p: Prop | undefined, calTz: string | null): { g: GTime; key: string } | null {
	if (!p) return null;
	const v = p.value.trim();
	const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
	if (!m) return null;
	const [, y, mo, d, h, mi, s = '00', z] = m;
	if (!h || p.params.VALUE === 'DATE') {
		const date = `${y}-${mo}-${d}`;
		return { g: { date }, key: date };
	}
	const local = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
	if (z) return { g: { dateTime: `${local}Z` }, key: String(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)) };
	const tz = ianaTz(p.params.TZID ?? calTz);
	return { g: { dateTime: local, timeZone: tz }, key: String(zonedEpoch(+y, +mo, +d, +h, +mi, +s, tz)) };
}

/** DURATION (PT1H30M, P1D…) en milisegundos */
function durationMs(v: string): number | null {
	const m = v.trim().match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
	if (!m) return null;
	const [, sign, w = '0', d = '0', h = '0', mi = '0', s = '0'] = m;
	const ms = (((+w * 7 + +d) * 24 + +h) * 60 + +mi) * 60_000 + +s * 1000;
	return sign === '-' ? -ms : ms;
}

/** Suma a un GTime (en hora local, sin líos de cambio de hora para algo tan corto) */
function plus(t: GTime, ms: number): GTime {
	if (t.date) {
		const d = new Date(`${t.date}T00:00:00Z`);
		d.setUTCDate(d.getUTCDate() + Math.max(1, Math.round(ms / 86_400_000)));
		return { date: d.toISOString().slice(0, 10) };
	}
	const z = t.dateTime!.endsWith('Z');
	const base = Date.parse(z ? t.dateTime! : `${t.dateTime}Z`);
	const out = new Date(base + ms).toISOString().slice(0, 19);
	return z ? { dateTime: `${out}Z` } : { dateTime: out, timeZone: t.timeZone };
}

/** EXDATE/RDATE con la zona traducida (Google no entiende «Romance Standard Time») */
function recurrenceLine(p: Prop, calTz: string | null): string {
	const params: string[] = [];
	if (p.params.VALUE) params.push(`VALUE=${p.params.VALUE}`);
	if (p.params.TZID || (calTz && !/Z/.test(p.value) && p.params.VALUE !== 'DATE')) params.push(`TZID=${ianaTz(p.params.TZID ?? calTz)}`);
	return `${p.name}${params.map((x) => `;${x}`).join('')}:${p.value.trim()}`;
}

// ---- Subir ---------------------------------------------------------------------------

type Existing = { id: string; sequence: number; status: string; recurring: boolean };

export type PushResult = {
	total: number;
	added: number;
	updated: number;
	removed: number;
	skipped: number;
	errors: { title: string; error: string }[];
};

const MAX_EVENTS = 5000;

const keyOf = (uid: string, original: string | null) => (original ? `${uid}#${original}` : uid);

function googleKey(t: { date?: string; dateTime?: string } | undefined): string | null {
	if (!t) return null;
	if (t.date) return t.date;
	const ms = t.dateTime ? Date.parse(t.dateTime) : NaN;
	return Number.isFinite(ms) ? String(ms) : null;
}

export async function pushIcs(text: string, calendarId = config.pushCalendarId): Promise<PushResult> {
	if (!calendarId) throw new Error('Falta PUSH_CALENDAR_ID en el .env');
	if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('Eso no es un .ics');
	const { list, calTz, method } = events(text);
	if (list.length > MAX_EVENTS) throw new Error(`Demasiados eventos (${list.length}); como mucho ${MAX_EVENTS}`);

	// Lo que ya hay (también lo borrado: si lo quitaste tú, no se vuelve a poner)
	const existing = new Map<string, Existing>();
	for (const e of await google.listRawAll(calendarId)) {
		if (!e.iCalUID) continue;
		existing.set(keyOf(e.iCalUID, googleKey(e.originalStartTime)), {
			id: e.id,
			sequence: e.sequence ?? 0,
			status: e.status,
			recurring: !!e.recurrence?.length
		});
	}

	const res: PushResult = { total: list.length, added: 0, updated: 0, removed: 0, skipped: 0, errors: [] };
	const fail = (title: string, e: unknown) => {
		if (res.errors.length < 20) res.errors.push({ title, error: (e instanceof Error ? e.message : String(e)).slice(0, 200) });
	};

	type Item = { key: string; uid: string; title: string; body: Record<string, unknown>; seq: number; cancelled: boolean; masterKey: string | null };
	const items: Item[] = [];
	for (const ev of list) {
		const uid = get(ev, 'UID')?.value.trim();
		const title = unescape(get(ev, 'SUMMARY')?.value ?? '(sin título)').trim() || '(sin título)';
		if (!uid) {
			res.skipped++;
			continue;
		}
		const start = toTime(get(ev, 'DTSTART'), calTz);
		if (!start) {
			fail(title, 'Sin fecha de inicio');
			continue;
		}
		let end = toTime(get(ev, 'DTEND'), calTz)?.g ?? null;
		if (!end) {
			const dur = get(ev, 'DURATION');
			end = plus(start.g, (dur && durationMs(dur.value)) ?? (start.g.date ? 86_400_000 : 0));
		}
		const rid = toTime(get(ev, 'RECURRENCE-ID'), calTz);
		const status = (get(ev, 'STATUS')?.value ?? '').trim().toUpperCase();
		const cancelled = status === 'CANCELLED' || method === 'CANCEL';
		const recurrence = [
			...all(ev, 'RRULE').map((p) => `RRULE:${p.value.trim()}`),
			...all(ev, 'EXDATE').map((p) => recurrenceLine(p, calTz)),
			...all(ev, 'RDATE').map((p) => recurrenceLine(p, calTz))
		];
		const desc = get(ev, 'DESCRIPTION');
		const loc = get(ev, 'LOCATION');
		const seq = Number(get(ev, 'SEQUENCE')?.value) || 0;
		const body: Record<string, unknown> = {
			iCalUID: uid,
			summary: title.slice(0, 1000),
			start: start.g,
			end,
			sequence: seq,
			...(desc ? { description: unescape(desc.value).slice(0, 8000) } : {}),
			...(loc ? { location: unescape(loc.value).slice(0, 1000) } : {}),
			...(!rid && recurrence.length ? { recurrence } : {}),
			...(rid ? { originalStartTime: rid.g } : {}),
			...((get(ev, 'TRANSP')?.value ?? '').trim().toUpperCase() === 'TRANSPARENT' ? { transparency: 'transparent' } : {}),
			...(status === 'TENTATIVE' ? { status: 'tentative' } : {})
		};
		items.push({ key: keyOf(uid, rid?.key ?? null), uid, title, body, seq, cancelled, masterKey: rid ? uid : null });
	}

	// Primero los eventos normales y las series; después los cambios de un día de una serie
	items.sort((a, b) => Number(!!a.masterKey) - Number(!!b.masterKey));
	const ids = new Map<string, string>([...existing.entries()].map(([k, v]) => [k, v.id]));

	const work = async (it: Item) => {
		const have = existing.get(it.key);
		try {
			if (it.cancelled) {
				if (have && have.status !== 'cancelled') {
					await google.deleteEvent(calendarId, have.id);
					res.removed++;
				} else res.skipped++;
				return;
			}
			// Ya estaba (o lo borraste tú): solo si viene una versión más nueva
			if (have && (have.status === 'cancelled' || it.seq <= have.sequence)) {
				res.skipped++;
				return;
			}
			if (it.masterKey) {
				const master = ids.get(it.masterKey);
				if (!master) {
					fail(it.title, 'Es un cambio de un día de una serie que no viene en el archivo');
					return;
				}
				it.body.recurringEventId = master;
			}
			const e = await google.importEvent(calendarId, it.body);
			ids.set(it.key, e.id);
			if (have) res.updated++;
			else res.added++;
		} catch (e) {
			fail(it.title, e);
		}
	};
	// Las series antes que sus cambios; dentro de cada grupo, de cuatro en cuatro
	for (const group of [items.filter((i) => !i.masterKey), items.filter((i) => i.masterKey)]) {
		for (let i = 0; i < group.length; i += 4) await Promise.all(group.slice(i, i + 4).map(work));
	}
	return res;
}
