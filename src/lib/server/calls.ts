// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamadas que te hace Claude por teléfono (con el servidor de voz y Twilio):
// - Programadas: «llámame mañana a las 7:30 para despertarme», «llámame a las 18 para
//   recordarme lo del taller». Las apunta Claude con schedule_call.
// - La de buenos días: cada día que elijas, a la hora que digas, te cuenta tu día.
// Si no lo coges (o el teléfono no está configurado), te llega el motivo como aviso.
import { feature } from './features';
import { config } from './config';
import { db, getSetting, setSetting } from './db';
import { canNotify, send } from './notify';
import { parseWhen } from './health';
import { addDays, localParts, localToDate, weekdayOf } from '#lib/time.ts';
import { voiceAuth } from './voice-sign';
import { PLAN_REASON } from './week-plan';

export type CallStatus = 'pending' | 'calling' | 'done' | 'failed' | 'cancelled';
export type ScheduledCall = { id: number; at: number; reason: string; kind: string; status: CallStatus; result: string | null; created_at: number; via?: string | null };

export const MORNING_REASON =
	'Es la llamada de buenos días. Cuéntale su día como lo haría un buen asistente: lo primero que tiene en el calendario y a qué hora salir, ' +
	'el tiempo (y si hace falta paraguas), los recordatorios de hoy y algo pendiente importante. Breve, natural y con energía; luego pregúntale si quiere algo.';

export const WAKE_REASON =
	'Es su llamada de despertador: le acaban de sonar las alarmas y te ha pedido que le llames para levantarse. ' +
	'Lo primero, que se despierte: saluda con energía y pregúntale algo sencillo para asegurarte de que está despierto. ' +
	'Luego cuéntale su día: lo primero que tiene en el calendario y a qué hora salir, el tiempo (y si hace falta paraguas) y los recordatorios de hoy. Breve y natural.';

/** Si el servidor de voz está configurado (el teléfono además necesita Twilio en voz). */
export const callsEnabled = () => feature('llamadas') && !!(config.voiceUrl && config.voiceSecret.length >= 24);

// ---- Programadas -----------------------------------------------------------------

export function scheduleCall(input: { date: string; time: string; reason: string; kind?: string }): ScheduledCall {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || !/^\d{1,2}:\d{2}$/.test(input.time)) throw new Error('Fecha u hora no válidas');
	const reason = input.reason.trim().slice(0, 1000);
	if (!reason) throw new Error('Falta el motivo de la llamada');
	const at = localToDate(input.date, input.time.padStart(5, '0')).getTime();
	if (at < Date.now() - 2 * 60_000) throw new Error('Esa hora ya ha pasado');
	const r = db
		.prepare('INSERT INTO scheduled_calls (at, reason, kind, status, created_at) VALUES (?, ?, ?, ?, ?)')
		.run(at, reason, input.kind ?? 'manual', 'pending', Date.now());
	return getCall(Number(r.lastInsertRowid))!;
}

export const getCall = (id: number) => db.prepare('SELECT * FROM scheduled_calls WHERE id = ?').get(id) as ScheduledCall | undefined;

export function upcomingCalls(): ScheduledCall[] {
	return db.prepare("SELECT * FROM scheduled_calls WHERE status = 'pending' ORDER BY at").all() as ScheduledCall[];
}

export function recentCalls(limit = 10): ScheduledCall[] {
	return db.prepare("SELECT * FROM scheduled_calls WHERE status != 'pending' ORDER BY at DESC LIMIT ?").all(limit) as ScheduledCall[];
}

function setStatus(id: number, status: CallStatus, result: string | null = null) {
	db.prepare('UPDATE scheduled_calls SET status = ?, result = ? WHERE id = ?').run(status, result, id);
}

export function cancelCall(id: number) {
	const c = getCall(id);
	if (!c) throw new Error('Esa llamada no existe');
	if (c.status !== 'pending') throw new Error('Esa llamada ya no está programada');
	setStatus(id, 'cancelled');
}

export function restoreCall(id: number) {
	setStatus(id, 'pending');
}

// ---- Llamada de buenos días con el atajo de las alarmas (kind 'wake') ----------------
// Lo pone un atajo del iPhone (POST /api/v1/wake) a la vez que tus alarmas: una sola por
// mañana; si lo vuelves a lanzar, cambia la hora. Ese día no hace falta la de buenos días.

/** Hora de despertar: «7:30» (la próxima vez que sean las 7:30) o una fecha con hora. */
export function wakeTime(v: unknown, date?: unknown): Date {
	const s = String(v ?? '').trim();
	const hm = /^(\d{1,2})[:.h](\d{2})$/.exec(s);
	if (hm) {
		const time = `${hm[1].padStart(2, '0')}:${hm[2]}`;
		if (Number(hm[1]) > 23 || Number(hm[2]) > 59) throw new Error('Hora no válida');
		if (date !== undefined && date !== null && date !== '') {
			if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('La fecha va como AAAA-MM-DD');
			return localToDate(String(date), time);
		}
		const today = localParts().date;
		const at = localToDate(today, time);
		return at.getTime() > Date.now() - 30_000 ? at : localToDate(addDays(today, 1), time);
	}
	const d = parseWhen(s);
	if (!d) throw new Error('No entiendo la hora (manda «7:30» o la fecha en ISO 8601)');
	return d;
}

/** via 'altavoz': duermes en casa (el atajo con la etiqueta NFC) y te despierta el Echo de tu cuarto. */
export function scheduleWake(at: Date, via: 'altavoz' | null = null): { call: ScheduledCall; replaced: number } {
	const t = at.getTime();
	if (t < Date.now() - 60_000) throw new Error('Esa hora ya ha pasado');
	if (t > Date.now() + 7 * 86_400_000) throw new Error('Como mucho, para dentro de una semana');
	const day = localParts(at).date;
	// Una por mañana: la que hubiera para ese día se sustituye
	const old = (db.prepare("SELECT * FROM scheduled_calls WHERE kind = 'wake' AND status = 'pending'").all() as ScheduledCall[]).filter((c) => localParts(new Date(c.at)).date === day);
	for (const c of old) setStatus(c.id, 'cancelled', 'Cambiada por otra hora');
	const r = db
		.prepare('INSERT INTO scheduled_calls (at, reason, kind, status, created_at, via) VALUES (?, ?, ?, ?, ?, ?)')
		.run(t, via === 'altavoz' ? 'Buenos días por el altavoz' : 'Llamada de buenos días', 'wake', 'pending', Date.now(), via);
	return { call: getCall(Number(r.lastInsertRowid))!, replaced: old.length };
}

export const nextWake = () => db.prepare("SELECT * FROM scheduled_calls WHERE kind = 'wake' AND status = 'pending' ORDER BY at LIMIT 1").get() as ScheduledCall | undefined;

/** Quita los despertadores pendientes (de un día o todos). Devuelve cuántos. */
export function cancelWake(day?: string): number {
	const list = (db.prepare("SELECT * FROM scheduled_calls WHERE kind = 'wake' AND status = 'pending'").all() as ScheduledCall[]).filter((c) => !day || localParts(new Date(c.at)).date === day);
	for (const c of list) setStatus(c.id, 'cancelled', 'Cancelada desde el atajo');
	return list.length;
}

// ---- La de buenos días ------------------------------------------------------------

// ---- Modelo de las llamadas ------------------------------------------------------------
// Con el que empieza cada llamada tuya (luego lo cambias con las teclas 1, 2 y 3).
// '' = el que diga CLAUDE_MODEL en el .env del servidor de voz.
export const VOICE_MODELS = ['haiku', 'sonnet'] as const;
export type VoiceModel = (typeof VOICE_MODELS)[number];
export const voiceModel = (): VoiceModel | '' => {
	const v = getSetting('voice.model');
	return (VOICE_MODELS as readonly string[]).includes(v) ? (v as VoiceModel) : '';
};
export function saveVoiceModel(m: string) {
	if (m !== '' && !(VOICE_MODELS as readonly string[]).includes(m)) throw new Error('Modelo no válido');
	setSetting('voice.model', m);
}

// ---- Grabaciones de las llamadas ---------------------------------------------------------
// Las guarda el servidor de voz (WAV, en su volumen) y se escuchan desde Ajustes › Consumo.
// Días que se guardan: 0 = no se graba, -1 = siempre; '' = lo que diga RECORDINGS_DAYS en voz (30).
export const RECORD_DAYS = [0, 7, 30, 90, -1] as const;
export function voiceRecordDays(): number | null {
	const v = getSetting('voice.recordDays');
	return v !== '' && (RECORD_DAYS as readonly number[]).includes(Number(v)) ? Number(v) : null;
}
export function saveVoiceRecordDays(d: unknown) {
	if (d === null || d === '') return setSetting('voice.recordDays', '');
	const n = Number(d);
	if (!(RECORD_DAYS as readonly number[]).includes(n)) throw new Error('Días no válidos');
	setSetting('voice.recordDays', String(n));
}

// Tope de llamadas salientes por hora (las que te hace Claude, recados y en tu nombre).
// 0 = sin tope; null = lo que diga OUTBOUND_PER_HOUR en voz (6).
export function voicePerHour(): number | null {
	const v = getSetting('voice.perHour');
	const n = Number(v);
	return v !== '' && Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}
export function saveVoicePerHour(d: unknown) {
	if (d === null || d === '') return setSetting('voice.perHour', '');
	const n = Number(d);
	if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error('Pon un número de 1 a 100, o 0 para quitar el tope');
	setSetting('voice.perHour', String(n));
}

export type Recording = { ref: string; file: string; at: number; seconds: number; bytes: number; via?: string };

const recAuth = () => voiceAuth('recordings');

/** Grabaciones que tiene el servidor de voz (vacío si no hay o no responde) */
export async function voiceRecordings(): Promise<Recording[]> {
	if (!callsEnabled()) return [];
	try {
		const res = await fetch(`${config.voiceUrl}/recordings`, { headers: { authorization: recAuth() }, signal: AbortSignal.timeout(5000) });
		return res.ok ? ((await res.json()) as Recording[]) : [];
	} catch {
		return [];
	}
}

/** El audio de una grabación (con Range, para poder saltar), o borrarla */
export async function recordingRequest(file: string, init: { method?: string; range?: string | null; signal?: AbortSignal } = {}) {
	if (!/^[a-zA-Z0-9_-]{1,120}$/.test(file)) throw new Error('Grabación no válida');
	const headers: Record<string, string> = { authorization: recAuth() };
	if (init.range) headers.range = init.range;
	// Tiempo máximo para que conteste, no para todo el audio (que puede tardar en bajar)
	const ac = new AbortController();
	const timer = setTimeout(() => ac.abort(new Error('El servidor de voz no contesta')), 15_000);
	const signal = init.signal ? AbortSignal.any([init.signal, ac.signal]) : ac.signal;
	try {
		return await fetch(`${config.voiceUrl}/recordings/${file}.wav`, { method: init.method ?? 'GET', headers, signal });
	} finally {
		clearTimeout(timer);
	}
}

export type MorningCall = { enabled: boolean; time: string; days: number[] };

export function morningCall(): MorningCall {
	try {
		const v = JSON.parse(getSetting('calls.morning', '')) as MorningCall;
		if (typeof v.time === 'string' && Array.isArray(v.days)) return { enabled: !!v.enabled, time: v.time, days: v.days.filter((d) => d >= 0 && d <= 6) };
	} catch {
		/* por defecto */
	}
	return { enabled: false, time: '07:30', days: [0, 1, 2, 3, 4] };
}

export function saveMorningCall(m: MorningCall) {
	if (!/^\d{2}:\d{2}$/.test(m.time)) throw new Error('Hora no válida');
	setSetting('calls.morning', JSON.stringify({ enabled: !!m.enabled, time: m.time, days: [...new Set(m.days)].filter((d) => d >= 0 && d <= 6).sort() }));
}

// ---- Llamar ---------------------------------------------------------------------------

/** Pide al servidor de voz que te llame ya. Lanza un Error legible si no puede. */
export async function placeCallNow(reason: string, kind = 'manual'): Promise<void> {
	if (!callsEnabled()) throw new Error('El servidor de voz no está configurado (VOICE_URL y VOICE_SECRET)');
	const auth = voiceAuth('outbound');
	let res: Response;
	try {
		res = await fetch(`${config.voiceUrl}/outbound`, {
			method: 'POST',
			headers: { authorization: auth, 'content-type': 'application/json' },
			body: JSON.stringify({ reason, kind }),
			signal: AbortSignal.timeout(20_000)
		});
	} catch (e) {
		throw new Error(`No llego al servidor de voz (${e instanceof Error ? e.message : e})`);
	}
	const data = (await res.json().catch(() => null)) as { error?: string } | null;
	if (!res.ok) throw new Error(data?.error ?? `El servidor de voz responde ${res.status}`);
}

/**
 * Recado a otro número: el servidor de voz llama, dice el mensaje (presentándose como tu
 * asistente) y cuelga. Devuelve el número tal como se marcó.
 */
export async function callAndSay(to: string, text: string): Promise<string> {
	if (!callsEnabled()) throw new Error('El servidor de voz no está configurado (VOICE_URL y VOICE_SECRET)');
	const auth = voiceAuth('message');
	let res: Response;
	try {
		res = await fetch(`${config.voiceUrl}/message`, {
			method: 'POST',
			headers: { authorization: auth, 'content-type': 'application/json' },
			body: JSON.stringify({ to, text }),
			signal: AbortSignal.timeout(30_000)
		});
	} catch (e) {
		throw new Error(`No llego al servidor de voz (${e instanceof Error ? e.message : e})`);
	}
	const data = (await res.json().catch(() => null)) as { error?: string; to?: string } | null;
	if (!res.ok) throw new Error(data?.error ?? `El servidor de voz responde ${res.status}`);
	return data?.to ?? to;
}

export type VoiceAccount = {
	twilioBalance?: { amount: number; currency: string };
	twilioMonth?: { total: number | null; currency: string; callsPrice: number | null; callsMinutes: number | null; numbersPrice: number | null };
	eleven?: { tier: string | null; used: number | null; limit: number | null; resetAt: number | null };
	twilioBalanceError?: string;
	twilioMonthError?: string;
	elevenError?: string;
};

/** Saldo de Twilio y créditos de ElevenLabs (los pide el servidor de voz, que tiene las claves). */
export async function voiceAccount(): Promise<VoiceAccount | { error: string } | null> {
	if (!callsEnabled()) return null;
	const auth = voiceAuth('usage');
	try {
		const res = await fetch(`${config.voiceUrl}/usage`, { headers: { authorization: auth }, signal: AbortSignal.timeout(12_000) });
		if (res.status === 404) return { error: 'Actualiza el servidor de voz para ver el saldo' };
		if (!res.ok) return { error: `El servidor de voz responde ${res.status}` };
		return (await res.json()) as VoiceAccount;
	} catch (e) {
		return { error: `No llego al servidor de voz (${e instanceof Error ? e.message : e})` };
	}
}

/** Cómo ha ido un recado (lo cuenta el servidor de voz al acabar la llamada). */
export async function messageCallResult(to: string, text: string, result: string, delivered: boolean) {
	console.log(`[llamadas] recado a ${to.slice(0, 6)}…: ${result}`);
	if (!canNotify()) return;
	await send({
		kind: 'llamada',
		title: delivered ? 'Recado entregado' : `Recado sin entregar (${result})`,
		body: `${to}: «${text}»`,
		path: '/',
		timed: true
	}).catch((e) => console.error('[llamadas]', e));
}

async function fallbackNotice(reason: string, why: string) {
	if (!canNotify()) return;
	await send({ kind: 'llamada', title: `Te he llamado (${why})`, body: reason, path: '/', timed: true }).catch((e) => console.error('[llamadas]', e));
}

/** No has cogido una llamada de Claude: te llega el motivo por escrito. */
export async function missedCall(reason: string, why: string, kind: string) {
	console.log(`[llamadas] llamada no atendida (${why}): ${reason.slice(0, 80)}`);
	// El despertador insiste: si no lo coges, vuelve a llamar a los 3 minutos (hasta 3 veces en total)
	if (kind === 'wake') {
		const lp = localParts();
		const dayStart = localToDate(lp.date, '00:00').getTime();
		const tries = (db.prepare("SELECT COUNT(*) AS n FROM scheduled_calls WHERE kind = 'wake' AND status IN ('done', 'failed', 'calling') AND at >= ? AND at < ?").get(dayStart, dayStart + 86_400_000) as { n: number }).n;
		const pending = db.prepare("SELECT 1 FROM scheduled_calls WHERE kind = 'wake' AND status = 'pending' AND at >= ? AND at < ?").get(dayStart, dayStart + 86_400_000);
		if (tries < 3 && !pending) {
			db.prepare('INSERT INTO scheduled_calls (at, reason, kind, status, created_at) VALUES (?, ?, ?, ?, ?)').run(Date.now() + 3 * 60_000, `Llamada de buenos días (intento ${tries + 1})`, 'wake', 'pending', Date.now());
			return;
		}
	}
	const body =
		kind === 'morning'
			? 'Era la llamada de buenos días. Tienes el resumen del día en el dashboard.'
			: kind === 'plan'
				? 'Era para organizar los próximos días. Vuelve a pedirla desde Calendario, o llámame tú y pulsa el 9.'
			: kind === 'wake'
				? 'Era tu llamada de buenos días y no la has cogido. ¿Sigues dormido?'
				: reason;
	await fallbackNotice(body, why);
}

let running = false;

/** Lo llama el planificador cada 30 s (y al programar una llamada para ya). */
export async function runDueCalls() {
	if (running) return;
	running = true;
	try {
		const now = Date.now();
		const due = db.prepare("SELECT * FROM scheduled_calls WHERE status = 'pending' AND at <= ? ORDER BY at").all(now) as ScheduledCall[];
		// El resumen del despertador en casa se escribe con la primera alarma, para que esté listo a su hora
		const soon = db.prepare("SELECT * FROM scheduled_calls WHERE status = 'pending' AND kind IN ('wake', 'morning') AND at > ? AND at <= ?").all(now, now + 4 * 60_000) as ScheduledCall[];
		if (soon.length) {
			const { wakeMode, prepareBriefing } = await import('./wake-speaker');
			for (const c of soon) if (wakeMode(c).mode === 'speaker') prepareBriefing(c.id);
		}
		for (const c of due) {
			// Si el dashboard estuvo apagado y ya han pasado más de 15 min, no tiene sentido llamar
			if (now - c.at > 15 * 60_000) {
				setStatus(c.id, 'failed', 'Se pasó la hora (el dashboard estaba parado)');
				await fallbackNotice(c.reason, 'no pude a tiempo');
				continue;
			}
			// Buenos días en casa: no te llama, te lo cuenta el Echo de tu cuarto (si falla, llamada)
			if (c.kind === 'wake' || c.kind === 'morning') {
				const { wakeMode, takeBriefing, speakBriefing } = await import('./wake-speaker');
				const m = wakeMode(c);
				if (m.mode === 'speaker') {
					setStatus(c.id, 'calling');
					try {
						const text = await takeBriefing(c.id);
						await speakBriefing(text, m.speaker);
						setStatus(c.id, 'done', 'Contado por el altavoz de tu cuarto');
						continue;
					} catch (e) {
						console.warn('[despertador] el altavoz ha fallado, te llamo:', e instanceof Error ? e.message : e);
					}
				}
			}
			setStatus(c.id, 'calling');
			try {
				const wake = c.reason.includes('intento') ? `${WAKE_REASON} Ya te ha llamado antes y no lo ha cogido: insiste un poco, con humor.` : WAKE_REASON;
				// En las programadas, además, repasa lo que tienes apuntado y no mueves
				const { followupReason } = await import('./followups');
				await placeCallNow((c.kind === 'morning' ? MORNING_REASON : c.kind === 'wake' ? wake : c.kind === 'plan' ? PLAN_REASON : c.reason) + followupReason(), c.kind);
				setStatus(c.id, 'done', 'Llamada hecha');
			} catch (e) {
				const msg = e instanceof Error ? e.message : String(e);
				console.warn(`[llamadas] no pude llamar: ${msg}`);
				setStatus(c.id, 'failed', msg.slice(0, 300));
				await fallbackNotice(c.kind === 'morning' ? 'Era la llamada de buenos días.' : c.kind === 'wake' ? 'Era la llamada de buenos días.' : c.reason, 'no he podido llamar');
			}
		}

		// La de buenos días: se programa sola cuando toca
		const m = morningCall();
		const lp = localParts();
		if (m.enabled && m.days.includes(weekdayOf(lp.date))) {
			const at = localToDate(lp.date, m.time).getTime();
			const already = db.prepare("SELECT 1 FROM scheduled_calls WHERE kind = 'morning' AND at = ?").get(at);
			// Si ese día tienes despertador, ya te cuenta el día él
			const dayStart = localToDate(lp.date, '00:00').getTime();
			const woke = db.prepare("SELECT 1 FROM scheduled_calls WHERE kind = 'wake' AND status != 'cancelled' AND at >= ? AND at < ?").get(dayStart, dayStart + 86_400_000);
			if (!already && !woke && now >= at - 60_000 && now - at < 10 * 60_000) {
				db.prepare('INSERT INTO scheduled_calls (at, reason, kind, status, created_at) VALUES (?, ?, ?, ?, ?)').run(at, 'Llamada de buenos días', 'morning', 'pending', now);
				running = false;
				return runDueCalls();
			}
		}
	} finally {
		running = false;
	}
}
