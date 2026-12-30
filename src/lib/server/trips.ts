// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Traslados: viven en un calendario de Google (por defecto, "Traslados").
//
// Formato de cada evento:
//   Título       → nombre del traslado (TRABAJO, UNI, Dentista…)
//   Inicio       → hora a la que tienes que LLEGAR
//   Fin          → opcional (p. ej. cuando sales del trabajo)
//   Ubicación    → destino (dirección o nombre de un lugar guardado)
//   Descripción  → el modo y, si quieres, la antelación y el origen:
//                     Transporte
//                     Salir 60 min antes
//                     Desde: Trabajo
//
// Además, si lo activas, los eventos con ubicación de tu calendario principal también
// son traslados (con el modo por defecto, o «Coche», «Moto», «Andando» en su descripción).
//
// Si no pones antelación, se calcula con el tráfico (Google Routes) o con la
// estimación por defecto. Si no pones origen, se sale del destino del traslado
// anterior de ese día o, si es el primero, de casa.
import { db, getSetting, setSetting } from './db';
import { config, integrations } from './config';
import { cached, invalidate } from './cache';
import * as google from './integrations/google';
import { addDays, hhmmToMinutes, localParts, localToDate, minutesToHHMM, weekdayOf } from '#lib/time.ts';

export type Mode = 'transit' | 'drive' | 'moto' | 'walk';
export const MODES: Mode[] = ['transit', 'drive', 'moto', 'walk'];
export const MODE_LABEL: Record<Mode, string> = {
	transit: 'Transporte',
	drive: 'Coche',
	moto: 'Moto',
	walk: 'Andando'
};

export type Place = { label: string; address: string };
export type Anchor = 'arrive' | 'leave';

export type PlannedLeg = {
	id: string; // id del evento (instancia)
	calendarId: string;
	seriesId: string | null; // id de la serie si se repite
	title: string;
	date: string;
	from_label: string;
	from_address: string;
	to_label: string;
	to_address: string;
	/** Hora de llegada: la del evento o, si sales a una hora fija, la calculada */
	arrive_time: string;
	end_time: string | null;
	/** Qué hora es la fija: llegar a una hora (lo normal) o salir a una hora (salir del trabajo a casa) */
	anchor: Anchor;
	mode: Mode;
	fixedLead: number | null; // "salir X min antes", si lo has fijado
	/** El «Desde:» del evento tal cual (null = automático) */
	from: string | null;
	minutes: number; // duración usada para calcular la salida
	live: boolean; // con el tráfico previsto y a menos de 3 h (se va afinando)
	/** De dónde sale la duración: fijada por ti, Google con el tráfico previsto a esa hora, Google sin tráfico o tu estimación */
	source: 'fixed' | 'traffic' | 'google' | 'default';
	leave: string;
	/** Enlace a la ruta en Google Maps para comprobarla */
	mapsUrl: string;
	/** Sale de un evento con ubicación de tu calendario (se cambia allí, no aquí) */
	auto: boolean;
};
export type Trip = { date: string; isToday: boolean; legs: PlannedLeg[] } | null;

// ---- Ajustes ---------------------------------------------------------------
export const tripsCalendarId = () => getSetting('trips.calendarId');
export const tripsEnabled = () => integrations.google() && google.isConnected() && !!tripsCalendarId();

export function getPlaces(): Place[] {
	try {
		const p = JSON.parse(getSetting('schedule.places', '[]')) as Place[];
		if (p.length) return p;
	} catch {
		/* vacío */
	}
	return [
		{ label: 'Casa', address: 'Puerta del Sol, Madrid' },
		{ label: 'Trabajo', address: 'Paseo de la Castellana 100, Madrid' },
		{ label: 'Uni', address: 'Campus Norte, Madrid' }
	];
}

export function savePlaces(places: Place[]) {
	setSetting('schedule.places', JSON.stringify(places));
}

// ---- Eventos con ubicación de tu calendario principal ------------------------
export const fromCalendarEnabled = () => getSetting('trips.fromCalendar', '1') === '1';
export const eventMode = (): Mode => {
	const m = getSetting('trips.eventMode', 'transit') as Mode;
	return MODES.includes(m) ? m : 'transit';
};
/** El calendario principal: el primero de la agenda (GOOGLE_CALENDAR_IDS), sin el de traslados */
export const sourceCalendar = () => google.agendaCalendars()[0] ?? null;

/** Ubicaciones que no son un sitio al que ir: reuniones online, enlaces… */
const ONLINE = /(https?:\/\/|www\.|meet\.google|google meet|teams|zoom|webex|skype|discord|jitsi|whereby|\bonline\b|en l[ií]nea|videollamada|virtual)/i;

/** En la descripción de un evento normal solo cuenta una línea que sea el modo y nada más («Coche», «en moto»…) */
function modeLine(desc: string | null): Mode | null {
	for (const raw of (desc ?? '').replace(/<[^>]+>/g, '\n').split('\n')) {
		const l = raw.trim().toLowerCase().replace(/^en\s+/, '').replace(/[.!]$/, '');
		const hit = (Object.entries(MODE_LABEL) as [Mode, string][]).find(([, label]) => label.toLowerCase() === l);
		if (hit) return hit[0];
		if (l === 'a pie') return 'walk';
		if (l === 'metro' || l === 'tren' || l === 'bus' || l === 'autobús') return 'transit';
	}
	return null;
}

export const homePlace = (): Place => getPlaces()[0] ?? { label: 'Casa', address: 'Casa' };
export const defaultMinutes = () => Number(getSetting('trips.defaultMinutes', '45')) || 45;
const margin = () => Number(getSetting('schedule.margin', '10')) || 0;

// ---- Formato del evento ---------------------------------------------------
const MODE_WORDS: [RegExp, Mode][] = [
	[/\b(moto|motocicleta)\b/i, 'moto'],
	[/\b(coche|carro|auto|conduciendo)\b/i, 'drive'],
	[/\b(andando|a pie|caminando|paseando)\b/i, 'walk'],
	[/\b(transporte|metro|tren|cercan[ií]as|bus|autob[uú]s|renfe|emt|interurbano)\b/i, 'transit']
];

/** Línea que marca un traslado en el que la hora del evento es la de SALIDA */
const LEAVE_LINE = 'Salgo a esta hora';
const LEAVE_DESC = /\b(salgo a (esta|la) hora|hora de salida|salida a esta hora|sal(go|ida) a las?\b(?! .*antes))/i;
const LEAVE_TITLE = /^\s*(salgo|salida|salir)\b/i;

/** ¿La hora del evento es a la que sales? «Salgo a esta hora» en la descripción o un título que empiece por «Salgo…». */
export function isDeparture(title: string, desc: string | null): boolean {
	const text = (desc ?? '').replace(/<[^>]+>/g, '\n');
	return LEAVE_DESC.test(text) || LEAVE_TITLE.test(title);
}

export function parseDescription(desc: string | null): { mode: Mode; lead: number | null; from: string | null } {
	const text = (desc ?? '').replace(/<[^>]+>/g, '\n'); // Google a veces guarda HTML
	let mode: Mode = 'transit';
	for (const [re, m] of MODE_WORDS) {
		if (re.test(text)) {
			mode = m;
			break;
		}
	}
	let lead: number | null = null;
	const h = text.match(/(\d+(?:[.,]\d+)?)\s*(h|horas?)\b(?:\s*y\s*(\d+)\s*min)?/i);
	const m = text.match(/(\d+)\s*(min|minutos?)\b/i);
	if (/antes|salir|antelaci/i.test(text)) {
		if (h) lead = Math.round(parseFloat(h[1].replace(',', '.')) * 60) + (h[3] ? Number(h[3]) : 0);
		else if (m) lead = Number(m[1]);
	}
	const from = text.match(/desde\s*:?\s*([^\n]+)/i)?.[1]?.trim() || null;
	return { mode, lead, from };
}

export function buildDescription(mode: Mode, lead: number | null, from: string | null, anchor: Anchor = 'arrive'): string {
	const lines = [MODE_LABEL[mode]];
	if (anchor === 'leave') lines.push(LEAVE_LINE);
	else if (lead) lines.push(`Salir ${lead} min antes`);
	if (from) lines.push(`Desde: ${from}`);
	return lines.join('\n');
}

function resolvePlace(text: string | null): Place | null {
	if (!text) return null;
	const norm = (x: string) => x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const t = norm(text);
	if (!t) return null;
	const places = getPlaces();
	const exact = places.find((p) => norm(p.label) === t || norm(p.address) === t);
	if (exact) return exact;
	// «Norte» encaja con «Campus Norte, Madrid», «Uni» con «Uni Centro»…
	const word = (hay: string, needle: string) => needle.length >= 3 && new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`).test(hay);
	return places.find((p) => word(norm(p.address), t) || word(norm(p.label), t) || word(t, norm(p.label))) ?? null;
}

const TRAVEL_URL: Record<Mode, string> = { transit: 'transit', drive: 'driving', moto: 'driving', walk: 'walking' };
export const mapsUrl = (from: string, to: string, mode: Mode) =>
	`https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(from)}&destination=${encodeURIComponent(to)}&travelmode=${TRAVEL_URL[mode]}`;

// ---- Lectura ---------------------------------------------------------------
type RawTrip = Omit<PlannedLeg, 'minutes' | 'live' | 'leave' | 'source' | 'mapsUrl'> & {
	/** La hora del evento: de llegada o de salida según anchor */
	at: string;
};
/** Hasta cuándo cuenta como pendiente: la llegada, o la salida más un trayecto normal */
const doneBy = (t: RawTrip) => hhmmToMinutes(t.at) + (t.anchor === 'leave' ? defaultMinutes() : 0);

/** Eventos con ubicación del calendario principal que piden ir a algún sitio (y no están ya en traslados) */
async function calendarStops(fromIso: string, toIso: string, own: google.CalEvent[]): Promise<google.CalEvent[]> {
	const src = sourceCalendar();
	if (!fromCalendarEnabled() || !src || src === tripsCalendarId()) return [];
	const home = homePlace();
	const events = await google.listEvents(fromIso, toIso, [src]).catch((e) => {
		console.warn('[traslados] calendario principal:', e instanceof Error ? e.message : e);
		return [] as google.CalEvent[];
	});
	const mins = (iso: string) => new Date(iso).getTime() / 60_000;
	return events.filter((e) => {
		const loc = e.location?.trim();
		if (e.allDay || !loc || ONLINE.test(loc)) return false;
		if (resolvePlace(loc)?.label === home.label) return false; // en casa no hay que ir a ningún sitio
		// Si ya tienes un traslado a la misma hora (±1 h) a ese sitio o con ese nombre, manda el traslado
		const place = resolvePlace(loc)?.address ?? loc;
		return !own.some((t) => {
			if (t.allDay || Math.abs(mins(t.start) - mins(e.start)) > 60) return false;
			const tp = resolvePlace(t.location)?.address ?? t.location ?? '';
			return tp.toLowerCase() === place.toLowerCase() || t.title.trim().toLowerCase() === e.title.trim().toLowerCase();
		});
	});
}

/** La ubicación en corto para enseñarla («Calle Mayor 5, 28013 Madrid» → «Calle Mayor 5») */
const shortPlace = (loc: string) => loc.split(',')[0].trim().slice(0, 60) || loc;

async function rawTrips(fromIso: string, toIso: string): Promise<RawTrip[]> {
	const cal = tripsCalendarId();
	if (!tripsEnabled()) return [];
	const own = await google.listEvents(fromIso, toIso, [cal]);
	const extra = new Set(await calendarStops(fromIso, toIso, own));
	// Todos juntos y por hora: el origen de cada uno es el destino del anterior de ese día
	const events = [...own, ...extra].sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
	const home = homePlace();
	const out: RawTrip[] = [];
	for (const e of events) {
		if (e.allDay) continue;
		const auto = extra.has(e);
		const date = e.start.slice(0, 10);
		const parsed = auto ? { mode: modeLine(e.description) ?? eventMode(), lead: null, from: null } : parseDescription(e.description);
		const { mode, lead, from } = parsed;
		const anchor: Anchor = !auto && isDeparture(e.title, e.description) ? 'leave' : 'arrive';
		const dest = resolvePlace(e.location) ?? (auto ? null : resolvePlace(e.title));
		const to_address = dest?.address ?? e.location ?? e.title;
		const to_label = dest?.label ?? (auto && e.location ? shortPlace(e.location) : e.title);
		// Origen: el "Desde" del evento, o el destino del anterior de ese día, o casa
		const prev = out.filter((t) => t.date === date).at(-1);
		const fromPlace = resolvePlace(from);
		const origin = from
			? { label: fromPlace?.label ?? from, address: fromPlace?.address ?? from }
			: prev
				? { label: prev.to_label, address: prev.to_address }
				: home;
		out.push({
			id: e.id,
			calendarId: e.calendarId,
			seriesId: e.recurringEventId,
			title: e.title,
			date,
			from_label: origin.label,
			from_address: origin.address,
			to_label,
			to_address,
			arrive_time: e.start.slice(11, 16),
			at: e.start.slice(11, 16),
			anchor,
			end_time: e.end.length > 10 ? e.end.slice(11, 16) : null,
			mode,
			fixedLead: anchor === 'leave' ? null : lead,
			from,
			auto
		});
	}
	return out;
}

/**
 * Duración del trayecto con Google Routes API (si hay key), la que te daría Google Maps
 * para ESE día y ESA hora, no la del momento en que lo miras:
 *  - Coche y moto: con el tráfico previsto a la hora de salida (TRAFFIC_AWARE con
 *    departureTime). Para «llegar a las 9» se calcula la salida y se afina una vez.
 *  - Transporte: con el horario de ese día («llegar a las…» o «salir a las…»).
 *  - Andando: siempre lo mismo.
 * Para no salirse del uso gratuito mensual de Google:
 *  - Cada traslado se guarda (sobrevive a reinicios) y se vuelve a pedir cada 3 días si falta
 *    más de una semana, cada 24 h esa semana, cada 3 h el mismo día y cada 15 min en las 3 h
 *    de antes, cuando la previsión ya cuenta el tráfico real.
 *  - Con tráfico, las próximas 3 semanas; más allá, el tiempo de Google sin tráfico.
 *  - Lo que ya pasó sin haberse calculado antes usa el tiempo sin tráfico (no gasta consultas caras).
 *  - Tope diario de peticiones (MAPS_DAILY_LIMIT, 120 por defecto).
 *  - La moto se calcula como coche: TWO_WHEELER es una tarifa más cara y apenas cambia el tiempo.
 */
type Minutes = { minutes: number; source: 'traffic' | 'google'; live?: boolean };
const PREDICT_DAYS = 21;

function underDailyLimit(): boolean {
	const key = `maps.calls.${localParts().date}`;
	const used = Number(getSetting(key, '0'));
	const limit = Number(process.env.MAPS_DAILY_LIMIT) || 120;
	if (used >= limit) return false;
	setSetting(key, String(used + 1));
	return true;
}

type RouteOpts = { traffic?: boolean; departure?: Date | null; arrival?: Date | null };

async function routesApi(t: RawTrip, o: RouteOpts = {}): Promise<number | null> {
	if (!underDailyLimit()) return null;
	const travelMode = { transit: 'TRANSIT', drive: 'DRIVE', moto: 'DRIVE', walk: 'WALK' }[t.mode];
	const body: Record<string, unknown> = {
		origin: { address: t.from_address },
		destination: { address: t.to_address },
		travelMode,
		languageCode: 'es-ES',
		regionCode: 'ES'
	};
	// Google solo acepta horas futuras (y arrivalTime solo en transporte)
	const soon = Date.now() + 60_000;
	if (o.arrival && o.arrival.getTime() > soon && t.mode === 'transit') body.arrivalTime = o.arrival.toISOString();
	else if (o.departure && o.departure.getTime() > soon) body.departureTime = o.departure.toISOString();
	if (o.traffic && (t.mode === 'drive' || t.mode === 'moto')) body.routingPreference = 'TRAFFIC_AWARE';
	try {
		const res = await fetch(`${process.env.GOOGLE_ROUTES_URL || 'https://routes.googleapis.com'}/directions/v2:computeRoutes`, {
			method: 'POST',
			headers: {
				'content-type': 'application/json',
				'X-Goog-Api-Key': config.googleMapsKey,
				'X-Goog-FieldMask': 'routes.duration'
			},
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(8000)
		});
		if (!res.ok) {
			console.error('[routes]', res.status, (await res.text()).slice(0, 300));
			return null;
		}
		const data = (await res.json()) as { routes?: { duration: string }[] };
		const secs = data.routes?.[0] ? parseInt(data.routes[0].duration) : NaN;
		if (!Number.isFinite(secs)) {
			console.error('[routes] sin ruta:', t.from_address, '→', t.to_address, t.mode);
			return null;
		}
		return Math.round(secs / 60);
	} catch (e) {
		console.error('[routes]', e instanceof Error ? e.message : e);
		return null;
	}
}

/** Tiempo de Google sin tráfico (andando, o coche a más de una semana), guardado 24 h. */
async function estimate(t: RawTrip): Promise<Minutes | null> {
	const key = `routes.est.${t.from_address}|${t.to_address}|${t.mode}`.toLowerCase();
	const saved = getSetting(key);
	if (saved) {
		try {
			const v = JSON.parse(saved) as { m: number; at: number };
			if (Date.now() - v.at < 24 * 3_600_000) return { minutes: v.m, source: 'google' };
		} catch {
			/* recalcular */
		}
	}
	return cached(`routes-est:${key}`, 10 * 60_000, async () => {
		const m = await routesApi(t);
		if (m === null) return saved ? { minutes: (JSON.parse(saved) as { m: number }).m, source: 'google' as const } : null;
		setSetting(key, JSON.stringify({ m, at: Date.now() }));
		return { minutes: m, source: 'google' as const };
	}).catch(() => null);
}

type EstRow = { minutes: number; fetched_at: number };
let lastCleanup = '';
function savedEstimate(key: string): EstRow | null {
	const today = localParts().date;
	if (lastCleanup !== today) {
		lastCleanup = today;
		db.prepare('DELETE FROM route_estimates WHERE date < ?').run(addDays(today, -2));
	}
	return (db.prepare('SELECT minutes, fetched_at FROM route_estimates WHERE key = ?').get(key) as EstRow | undefined) ?? null;
}
function saveEstimate(key: string, date: string, minutes: number) {
	db.prepare('INSERT INTO route_estimates (key, date, minutes, fetched_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET minutes = excluded.minutes, fetched_at = excluded.fetched_at').run(
		key,
		date,
		minutes,
		Date.now()
	);
}

/** Coche o moto con el tráfico previsto a la hora a la que sales. */
async function predictCar(t: RawTrip, guess: number | null): Promise<number | null> {
	const at = localToDate(t.date, t.at);
	if (t.anchor === 'leave') return routesApi(t, { traffic: true, departure: at });
	// Para llegar a una hora: salida = llegada − trayecto − margen. El trayecto depende de la
	// hora de salida, así que se prueba con lo último que se sabía y se afina una vez si cambia.
	const departAt = (m: number) => new Date(at.getTime() - (m + margin()) * 60_000);
	const first = guess ?? defaultMinutes();
	const m1 = await routesApi(t, { traffic: true, departure: departAt(first) });
	if (m1 === null || Math.abs(m1 - first) <= 5) return m1;
	return (await routesApi(t, { traffic: true, departure: departAt(m1) })) ?? m1;
}

/** Lo que tarda este traslado en su día y hora, según Google. */
async function timedMinutes(t: RawTrip): Promise<Minutes | null> {
	if (!integrations.maps()) return null;
	if (t.mode === 'walk') return estimate(t);
	const car = t.mode === 'drive' || t.mode === 'moto';
	const hoursAhead = (localToDate(t.date, t.at).getTime() - Date.now()) / 3_600_000;
	if (car && hoursAhead > PREDICT_DAYS * 24) return estimate(t);
	const source: Minutes['source'] = car ? 'traffic' : 'google';
	const live = car && hoursAhead <= 3 && hoursAhead > -1;
	const key = [t.from_address, t.to_address, t.mode, t.date, t.anchor, t.at].join('|').toLowerCase();
	return cached(`routes-at:${key}`, 60_000, async () => {
		const row = savedEstimate(key);
		const ttl = hoursAhead <= 3 ? 15 * 60_000 : hoursAhead <= 24 ? 3 * 3_600_000 : hoursAhead <= 168 ? 24 * 3_600_000 : 72 * 3_600_000;
		// Ya en camino (o pasado): se queda lo que se calculó para esa hora
		const leaveBy = localToDate(t.date, t.at).getTime() - (t.anchor === 'leave' ? 0 : ((row?.minutes ?? defaultMinutes()) + margin()) * 60_000);
		const started = leaveBy < Date.now() + 60_000;
		if (row && (Date.now() - row.fetched_at < ttl || started)) return { minutes: row.minutes, source, live };
		if (started) return estimate(t);
		const at = localToDate(t.date, t.at);
		const m = car
			? await predictCar(t, row?.minutes ?? null)
			: await routesApi(t, t.anchor === 'leave' ? { departure: at } : { arrival: at });
		if (m === null) return row ? { minutes: row.minutes, source, live } : estimate(t);
		saveEstimate(key, t.date, m);
		return { minutes: m, source, live };
	}).catch(() => null);
}

async function plan(raw: RawTrip): Promise<PlannedLeg> {
	const { at: _at, ...t } = raw;
	const url = mapsUrl(t.from_address, t.to_address, t.mode);
	if (raw.anchor === 'leave') {
		// Sales a una hora fija: se calcula a qué hora llegas (sin margen: no hay cita que cumplir)
		const est = await timedMinutes(raw);
		const minutes = est?.minutes ?? defaultMinutes();
		return {
			...t,
			minutes,
			live: !!est?.live,
			source: est?.source ?? 'default',
			mapsUrl: url,
			leave: raw.at,
			arrive_time: minutesToHHMM(Math.min(hhmmToMinutes(raw.at) + minutes, 23 * 60 + 59))
		};
	}
	if (t.fixedLead) {
		// Antelación fijada por ti: manda sobre todo lo demás
		return { ...t, minutes: t.fixedLead, live: false, source: 'fixed', mapsUrl: url, leave: minutesToHHMM(hhmmToMinutes(t.arrive_time) - t.fixedLead) };
	}
	const est = await timedMinutes(raw);
	const minutes = est?.minutes ?? defaultMinutes();
	return {
		...t,
		minutes,
		live: !!est?.live,
		source: est?.source ?? 'default',
		mapsUrl: url,
		leave: minutesToHHMM(hhmmToMinutes(t.arrive_time) - minutes - margin())
	};
}

/**
 * Trayecto suelto, sin evento en el calendario: «¿a qué hora salgo para llegar a las 9 a
 * la oficina?». Sin hora de llegada, calcula cuánto se tarda saliendo ahora.
 */
export async function planAdHoc(input: { to: string; arrive_time?: string; leave_time?: string; date?: string; mode?: Mode; from?: string }) {
	const now = localParts();
	const date = input.date ?? now.date;
	const nowMin = now.hour * 60 + now.minute;
	// Con hora de salida («si salgo a las 6, ¿a qué hora llego?») se calcula la llegada
	const leaving = !input.arrive_time && !!input.leave_time;
	const arrive = input.arrive_time ?? minutesToHHMM(Math.min(nowMin + defaultMinutes(), 23 * 60 + 59));
	const at = leaving ? input.leave_time! : arrive;
	const dest = resolvePlace(input.to);
	const origin = input.from ? (resolvePlace(input.from) ?? { label: input.from, address: input.from }) : homePlace();
	const mode: Mode = input.mode && MODES.includes(input.mode) ? input.mode : 'transit';
	const leg = await plan({
		id: 'adhoc',
		calendarId: '',
		seriesId: null,
		title: dest?.label ?? input.to,
		date,
		from_label: origin.label,
		from_address: origin.address,
		to_label: dest?.label ?? input.to,
		to_address: dest?.address ?? input.to,
		arrive_time: at,
		at,
		anchor: leaving ? 'leave' : 'arrive',
		end_time: null,
		mode,
		fixedLead: null,
		from: input.from ?? null,
		auto: false
	});
	return {
		desde: leg.from_label,
		hasta: leg.to_label,
		modo: MODE_LABEL[leg.mode],
		dia: date,
		llegar: input.arrive_time || leaving ? leg.arrive_time : null,
		salir: input.arrive_time || leaving ? leg.leave : null,
		...(leaving ? { llegada_estimada: true } : {}),
		minutos_de_trayecto: leg.minutes,
		margen_incluido_min: input.arrive_time ? margin() : 0,
		calculo:
			leg.source === 'traffic'
				? 'Google Maps con el tráfico previsto a esa hora'
				: leg.source === 'google'
					? 'Google Maps (horario de transporte de ese día, o sin tráfico)'
					: 'estimación por defecto (sin Google Maps)',
		mapa: leg.mapsUrl,
		lugares_guardados: getPlaces().map((p) => p.label)
	};
}

/** Traslados entre dos fechas, ya con la hora de salida calculada. */
export async function listTrips(fromIso: string, toIso: string): Promise<PlannedLeg[]> {
	return Promise.all((await rawTrips(fromIso, toIso)).map(plan));
}

/** Próximo día con traslados (hoy si aún queda alguno por hacer). */
export async function nextTrip(): Promise<Trip> {
	if (!tripsEnabled()) return null;
	const now = localParts();
	const nowMin = now.hour * 60 + now.minute;
	const raw = await rawTrips(now.date, addDays(now.date, 13));
	const dates = [...new Set(raw.map((t) => t.date))].sort();
	for (const date of dates) {
		const legs = raw.filter((t) => t.date === date);
		if (date === now.date && !legs.some((l) => doneBy(l) > nowMin)) continue;
		return { date, isToday: date === now.date, legs: await Promise.all(legs.map(plan)) };
	}
	return null;
}

export async function todayHasTrips(): Promise<boolean> {
	if (!tripsEnabled()) return false;
	const d = localParts().date;
	return (await rawTrips(d, d)).length > 0;
}

// ---- Escritura -------------------------------------------------------------
export type TripInput = {
	title: string;
	destination: string; // nombre de un lugar guardado o dirección
	date: string; // primera fecha
	/** Qué hora es la fija: llegar a esa hora (por defecto) o salir a esa hora */
	anchor?: Anchor;
	arrive: string; // HH:MM: la de llegada o, con anchor 'leave', la de salida
	end?: string | null; // HH:MM opcional
	mode: Mode;
	lead?: number | null; // salir X min antes
	from?: string | null;
	weekdays?: number[]; // 0 = lunes; si viene, se repite cada semana esos días
	until?: string | null; // YYYY-MM-DD, fin de la repetición
};

const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export async function createTrip(input: TripInput): Promise<{ id: string; calendarId: string }> {
	const cal = tripsCalendarId();
	if (!tripsEnabled()) throw new Error('Elige primero el calendario de traslados en Ajustes › Traslados');
	const place = resolvePlace(input.destination);
	let date = input.date;
	let recurrence: string[] | undefined;
	if (input.weekdays?.length) {
		// La primera instancia tiene que caer en uno de los días elegidos
		date = firstOn(date, input.weekdays);
		recurrence = recurrenceRule(input.weekdays, input.until);
	}
	const anchor: Anchor = input.anchor === 'leave' ? 'leave' : 'arrive';
	const end = input.end && input.end > input.arrive ? input.end : minutesToHHMM(Math.min(hhmmToMinutes(input.arrive) + 30, 23 * 60 + 59));
	const r = await google.createEvent({
		calendarId: cal,
		title: input.title,
		date,
		start: input.arrive,
		end,
		location: place?.address ?? input.destination,
		description: buildDescription(input.mode, anchor === 'leave' ? null : (input.lead ?? null), input.from ?? null, anchor),
		recurrence
	});
	return r;
}

function recurrenceRule(weekdays: number[], until: string | null | undefined) {
	const days = [...new Set(weekdays)].sort();
	const u = until ? `;UNTIL=${until.replace(/-/g, '')}T235959Z` : '';
	return [`RRULE:FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(',')}${u}`];
}

/** Primer día desde `date` (incluido) que cae en uno de esos días de la semana */
function firstOn(date: string, weekdays: number[]) {
	for (let i = 0; i < 7 && !weekdays.includes(weekdayOf(date)); i++) date = addDays(date, 1);
	return date;
}

/** Cómo se repite una serie: días de la semana y hasta cuándo. */
export async function seriesInfo(seriesId: string): Promise<{ weekdays: number[]; until: string | null; start: string } | null> {
	if (!tripsEnabled()) return null;
	const ev = await google.getEvent(tripsCalendarId(), seriesId);
	const rule = ev.recurrence?.find((r) => r.startsWith('RRULE:'));
	if (!rule) return null;
	const byday = rule.match(/BYDAY=([A-Z,]+)/)?.[1]?.split(',') ?? [];
	const until = rule.match(/UNTIL=(\d{4})(\d{2})(\d{2})/);
	const start = (ev.start.dateTime ?? ev.start.date ?? '').slice(0, 10);
	const weekdays = byday.map((d) => BYDAY.indexOf(d.slice(-2))).filter((i) => i >= 0);
	return { weekdays: weekdays.length ? weekdays : [weekdayOf(start)], until: until ? `${until[1]}-${until[2]}-${until[3]}` : null, start };
}

/**
 * Cambia un traslado. scope 'one' cambia ese día (si es de una serie, solo esa vez);
 * 'all' cambia la serie entera (nombre, destino, horas, modo y qué días se repite).
 * Un traslado suelto se puede convertir en semanal pasándole weekdays.
 */
export async function updateTrip(id: string, seriesId: string | null, scope: 'one' | 'all', input: TripInput) {
	if (!tripsEnabled()) throw new Error('Elige primero el calendario de traslados en Ajustes › Traslados');
	const cal = tripsCalendarId();
	const place = resolvePlace(input.destination);
	const anchor: Anchor = input.anchor === 'leave' ? 'leave' : 'arrive';
	const end = input.end && input.end > input.arrive ? input.end : minutesToHHMM(Math.min(hhmmToMinutes(input.arrive) + 30, 23 * 60 + 59));
	const common = {
		title: input.title,
		start: input.arrive,
		end,
		location: place?.address ?? input.destination,
		description: buildDescription(input.mode, anchor === 'leave' ? null : (input.lead ?? null), input.from ?? null, anchor)
	};
	if (scope === 'all' && seriesId) {
		const info = await seriesInfo(seriesId);
		const weekdays = input.weekdays?.length ? input.weekdays : (info?.weekdays ?? []);
		if (!weekdays.length) throw new Error('Elige qué días se repite');
		// La serie empieza donde empezaba (o el primer día elegido a partir de ahí)
		const date = firstOn(info?.start || input.date, weekdays);
		await google.updateEvent(cal, seriesId, { ...common, date, recurrence: recurrenceRule(weekdays, input.until ?? null) });
	} else if (!seriesId && input.weekdays?.length) {
		const date = firstOn(input.date, input.weekdays);
		await google.updateEvent(cal, id, { ...common, date, recurrence: recurrenceRule(input.weekdays, input.until ?? null) });
	} else {
		await google.updateEvent(cal, id, { ...common, date: input.date });
	}
	invalidate('routes-at:');
}

/** Borra un día concreto o la serie entera. */
export async function deleteTrip(id: string, seriesId: string | null, scope: 'one' | 'all') {
	const cal = tripsCalendarId();
	await google.deleteEvent(cal, scope === 'all' && seriesId ? seriesId : id);
}

/** Pasa el horario base antiguo (tabla local) a eventos semanales. */
export async function importLegacySchedule(): Promise<number> {
	const legs = db.prepare('SELECT * FROM schedule_legs ORDER BY weekday, position').all() as {
		weekday: number;
		from_label: string;
		to_label: string;
		to_address: string;
		arrive_time: string;
		mode: Mode;
		est_minutes: number;
	}[];
	// Agrupamos los que son el mismo trayecto en días distintos
	const groups = new Map<string, { leg: (typeof legs)[number]; days: number[] }>();
	for (const l of legs) {
		const k = [l.from_label, l.to_label, l.arrive_time, l.mode].join('|');
		if (!groups.has(k)) groups.set(k, { leg: l, days: [] });
		groups.get(k)!.days.push(l.weekday);
	}
	const today = localParts().date;
	let n = 0;
	for (const { leg, days } of groups.values()) {
		const fromIsHome = leg.from_label === homePlace().label;
		await createTrip({
			title: leg.to_label.toUpperCase(),
			destination: leg.to_label,
			date: today,
			arrive: leg.arrive_time,
			mode: leg.mode,
			lead: integrations.maps() ? null : leg.est_minutes + margin(),
			from: fromIsHome ? null : leg.from_label,
			weekdays: days
		});
		n++;
	}
	if (n) db.prepare('DELETE FROM schedule_legs').run();
	return n;
}

export const legacyCount = () =>
	(db.prepare('SELECT COUNT(*) AS n FROM schedule_legs').get() as { n: number }).n;
