// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamadas salientes: Claude te llama (lo pide el dashboard: una llamada programada, la de
// buenos días…). Solo llama a tus números (TWILIO_OWNER_NUMBERS[0]), nunca a otros.
//
// 1. El dashboard pide la llamada a POST /outbound (red local, firmado con VOICE_SECRET).
// 2. Se crea con la API de Twilio, con detección de contestador.
// 3. Al descolgar, Twilio pide /twilio/outbound: si es una persona, se abre el stream y
//    Claude empieza diciendo por qué llama; si es el buzón, cuelga.
// 4. Si no lo coges (o salta el buzón), se avisa al dashboard para que te mande un aviso.
//
// Recados a otros números («llama a mi madre y dile que ya bajo»): una llamada de un solo
// sentido. Claude no conversa con nadie más: suena el recado con la voz de Charlie y
// cuelga. Solo números españoles normales.
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { config, normalizePhone, outboundMissing } from './config.js';
import { callDash } from './dash.js';
import { outboundPerHour, refreshSettings } from './settings.js';
import { logUsage } from './spent.js';
import { defaultVoice, synthesizeMp3 } from './tts.js';
import { prepareAgent, prepareOwnerCall, type AgentTask, type OwnerPrep } from './call.js';

export type Outbound = {
	id: string;
	reason: string;
	kind: string;
	createdAt: number;
	sid: string | null;
	connected: boolean;
	missedSent: boolean;
	/** Claude ya arrancado y con lo que te va a decir, preparado mientras suena */
	prep?: OwnerPrep | null;
};

const pending = new Map<string, Outbound>();
const recent: number[] = [];

export class OutboundError extends Error {
	constructor(
		message: string,
		public status: number
	) {
		super(message);
	}
}

/** Tope de llamadas salientes por hora (0 = sin tope). Se cambia en Ajustes › Llamadas. */
async function underLimit(now: number) {
	while (recent.length && recent[0] < now - 3_600_000) recent.shift();
	// El tope puede haber cambiado en la web hace un momento: se mira antes de cada llamada
	await refreshSettings();
	const max = outboundPerHour();
	if (max > 0 && recent.length >= max)
		throw new OutboundError(`Ya van ${recent.length} llamadas en la última hora (el tope es ${outboundPerHour()}; lo cambias o lo quitas en Ajustes › Llamadas)`, 429);
}

/** POST a la API de Twilio para crear una llamada. Devuelve el CallSid. */
async function createCall(form: URLSearchParams): Promise<string> {
	const res = await fetch(`${config.twilioApi}/2010-04-01/Accounts/${config.twilioAccountSid}/Calls.json`, {
		method: 'POST',
		headers: {
			authorization: `Basic ${Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64')}`,
			'content-type': 'application/x-www-form-urlencoded'
		},
		body: form,
		signal: AbortSignal.timeout(15_000)
	});
	const data = (await res.json().catch(() => null)) as {
		sid?: string;
		message?: string;
		code?: number;
	} | null;
	if (!res.ok || !data?.sid)
		throw new OutboundError(`Twilio no ha podido llamar: ${data?.message ?? res.status}${data?.code ? ` (código ${data.code})` : ''}`, 502);
	return data.sid;
}

export async function placeCall(input: { reason: string; kind?: string }): Promise<Outbound> {
	const missing = outboundMissing();
	if (missing.length) throw new OutboundError(`Falta configurar: ${missing.join(', ')}`, 503);
	const reason = input.reason.trim().slice(0, 2500);
	if (!reason) throw new OutboundError('Falta el motivo de la llamada', 400);
	const now = Date.now();
	await underLimit(now);

	for (const [k, v] of pending) if (now - v.createdAt > 30 * 60_000) pending.delete(k);
	const call: Outbound = {
		id: randomBytes(12).toString('base64url'),
		reason,
		kind: input.kind ?? 'manual',
		createdAt: now,
		sid: null,
		connected: false,
		missedSent: false
	};

	const base = config.twilioPublicUrl;
	const form = new URLSearchParams({
		To: config.twilioOwners[0],
		From: config.twilioNumber,
		Url: `${base}/twilio/outbound?id=${call.id}`,
		Method: 'POST',
		StatusCallback: `${base}/twilio/status?id=${call.id}`,
		StatusCallbackMethod: 'POST',
		// Si salta el buzón de voz, no dejamos a Claude hablando con él
		MachineDetection: 'Enable',
		Timeout: '30'
	});
	// Mientras suena, Claude arranca y prepara lo que te va a decir
	call.prep = prepareOwnerCall(reason, call.kind);
	try {
		call.sid = await createCall(form);
	} catch (e) {
		call.prep.session.kill();
		throw e;
	}
	recent.push(now);
	pending.set(call.id, call);
	console.log(`[teléfono] llamando (${call.kind}): ${reason.slice(0, 80)}`);
	return call;
}

export const outboundById = (id: string | null) => (id ? (pending.get(id) ?? null) : null);

/** No lo has cogido (o era el buzón): el dashboard te deja un aviso por escrito. */
export function missed(call: Outbound, why: string) {
	if (call.connected || call.missedSent) return;
	call.missedSent = true;
	if (call.prep && !call.prep.adopted) call.prep.session.kill();
	console.log(`[teléfono] llamada no atendida (${why})`);
	callDash('call_missed', { reason: call.reason, kind: call.kind, why }, 10_000).catch((e) =>
		console.warn('[teléfono] no pude avisar al dashboard de la llamada perdida:', e instanceof Error ? e.message : e)
	);
}

// ---- Recados a otros números -------------------------------------------------------

export type MessageCall = {
	id: string;
	to: string;
	text: string;
	file: string | null;
	sid: string | null;
	createdAt: number;
	answered: boolean;
	reported: boolean;
};

const messages = new Map<string, MessageCall>();

/**
 * Solo números españoles de los de siempre: móviles (6, 7) y fijos (8, 9), sin los de
 * tarificación especial (80x, 90x) ni los cortos. Y nunca el propio número de Twilio.
 */
export function messageNumber(raw: string): string {
	let n = normalizePhone(raw);
	if (/^[6789]\d{8}$/.test(n)) n = `+34${n}`;
	if (!/^\+34[6789]\d{8}$/.test(n) || /^\+34(80|90)/.test(n))
		throw new OutboundError('Solo puedo llamar a móviles y fijos de España (nada de 80x/90x ni internacionales)', 400);
	if (n === config.twilioNumber) throw new OutboundError('Ese es mi propio número', 400);
	return n;
}

/**
 * Lo que oye quien lo coge: el recado tal cual (si quieres que se presente como tu
 * asistente, va en el propio recado) y una despedida.
 */
export function messageScript(text: string): string {
	const t = text.trim().replace(/\s+/g, ' ');
	return `${/[.!?…]$/.test(t) ? t : `${t}.`} Adiós.`;
}

export async function placeMessageCall(input: { to: string; text: string }): Promise<MessageCall> {
	const missing = outboundMissing();
	if (missing.length) throw new OutboundError(`Falta configurar: ${missing.join(', ')}`, 503);
	const to = messageNumber(input.to);
	const text = input.text.trim().slice(0, 300);
	if (!text) throw new OutboundError('Falta qué le digo', 400);
	const now = Date.now();
	await underLimit(now);
	for (const [k, v] of messages) if (now - v.createdAt > 60 * 60_000) messages.delete(k);

	const call: MessageCall = {
		id: randomBytes(12).toString('base64url'),
		to,
		text,
		file: null,
		sid: null,
		createdAt: now,
		answered: false,
		reported: false
	};
	// El recado se graba antes de llamar, para que suene en cuanto descuelgue
	try {
		const dir = join(config.dataDir, 'recados');
		await mkdir(dir, { recursive: true });
		const file = `${call.id}.mp3`;
		await writeFile(join(dir, file), await synthesizeMp3(messageScript(text), await defaultVoice()));
		call.file = file;
		// Ya está gastado, aunque luego la llamada no salga
		logUsage('recado', `recado:${call.id}`, [{ service: 'tts', model: config.elevenModel, units: messageScript(text).length }]);
	} catch (e) {
		console.warn('[teléfono] no pude grabar el recado con Charlie, irá con la voz de Twilio:', e instanceof Error ? e.message : e);
	}
	const base = config.twilioPublicUrl;
	messages.set(call.id, call);
	try {
		call.sid = await createCall(
			new URLSearchParams({
				To: to,
				From: config.twilioNumber,
				Url: `${base}/twilio/message?id=${call.id}`,
				Method: 'POST',
				StatusCallback: `${base}/twilio/status?id=${call.id}`,
				StatusCallbackMethod: 'POST',
				Timeout: '30'
			})
		);
	} catch (e) {
		messages.delete(call.id);
		throw e;
	}
	recent.push(now);
	console.log(`[teléfono] recado a ${to.slice(0, 6)}…${to.slice(-3)}: ${text.slice(0, 80)}`);
	return call;
}

export const messageById = (id: string | null) => (id ? (messages.get(id) ?? null) : null);
export const messageFile = (file: string) => [...messages.values()].some((m) => m.file === file);

/** Cómo ha ido el recado: el dashboard te lo cuenta («se lo he dicho» o «no lo ha cogido»). */
export function messageResult(call: MessageCall, status: string) {
	if (call.reported) return;
	call.reported = true;
	const labels: Record<string, string> = {
		busy: 'ocupado',
		'no-answer': 'no lo ha cogido',
		failed: 'ha fallado',
		canceled: 'cancelada',
		completed: 'no lo ha cogido'
	};
	const result = call.answered && status === 'completed' ? 'entregado' : (labels[status] ?? status);
	console.log(`[teléfono] recado: ${result}`);
	const ref = `recado:${call.id}`;
	if (call.sid) reportTwilioCost(call.sid, 'recado', ref);
	callDash('message_call_result', { to: call.to, text: call.text, result, delivered: result === 'entregado' }, 10_000).catch((e) =>
		console.warn('[teléfono] no pude avisar al dashboard del recado:', e instanceof Error ? e.message : e)
	);
}

// ---- Lo que cuesta cada llamada en Twilio -------------------------------------------

const twilioAuth = () => `Basic ${Buffer.from(`${config.twilioAccountSid}:${config.twilioAuthToken}`).toString('base64')}`;
const twilioOff = () => !config.twilioAccountSid || !config.twilioAuthToken;

async function twilioGet<T>(path: string): Promise<T> {
	const res = await fetch(`${config.twilioApi}/2010-04-01/Accounts/${config.twilioAccountSid}${path}`, {
		headers: { authorization: twilioAuth() },
		signal: AbortSignal.timeout(10_000)
	});
	if (!res.ok) throw new Error(`Twilio ${res.status}`);
	return (await res.json()) as T;
}

/**
 * Twilio pone el precio de una llamada un rato después de colgar: se mira al minuto, a
 * los 3 y a los 10, y se apunta en el dashboard (precio real, en dólares).
 */
export function reportTwilioCost(sid: string, source: string, ref: string) {
	// TWILIO_PRICE_WAIT_MS solo para pruebas (en vez de esperar un minuto)
	const unit = Number(process.env.TWILIO_PRICE_WAIT_MS) || 60_000;
	const waits = [unit, unit * 3, unit * 10];
	if (!/^CA[0-9a-f]{32}$/i.test(sid) || twilioOff()) return;
	const attempt = async (i: number): Promise<void> => {
		let call: { price?: string | null; duration?: string | null; direction?: string } | null = null;
		try {
			call = await twilioGet(`/Calls/${sid}.json`);
		} catch (e) {
			if (i === waits.length - 1) console.warn('[teléfono] no pude mirar el precio de la llamada:', e instanceof Error ? e.message : e);
		}
		const price = call?.price != null && call.price !== '' ? Math.abs(Number(call.price)) : null;
		if ((price === null || !call) && i < waits.length - 1) {
			setTimeout(() => void attempt(i + 1), waits[i + 1] - waits[i]);
			return;
		}
		if (!call) return;
		const event = { service: 'twilio', model: call.direction ?? null, units: Number(call.duration) || 0, cost_usd: price };
		logUsage(source, ref, [event]);
	};
	setTimeout(() => void attempt(0), waits[0]);
}

/** Saldo y gasto del mes en Twilio, y créditos de ElevenLabs (para Ajustes › Consumo). */
export async function accountUsage(): Promise<Record<string, unknown>> {
	const out: Record<string, unknown> = {};
	if (!twilioOff()) {
		try {
			const b = await twilioGet<{ balance?: string; currency?: string }>('/Balance.json');
			out.twilioBalance = { amount: Number(b.balance), currency: b.currency ?? 'USD' };
		} catch (e) {
			out.twilioBalanceError = e instanceof Error ? e.message : String(e);
		}
		try {
			// Twilio tiene cientos de categorías: se piden solo las que interesan (si no, «totalprice»
			// puede quedar fuera de la primera página)
			type Rec = { category: string; price: string; price_unit: string; usage: string };
			const get = async (c: string) =>
				(await twilioGet<{ usage_records?: Rec[] }>(`/Usage/Records/ThisMonth.json?Category=${c}`)).usage_records?.find((x) => x.category === c) ?? null;
			const [total, calls, numbers] = await Promise.all([get('totalprice'), get('calls'), get('phonenumbers')]);
			out.twilioMonth = {
				total: total ? Number(total.price) : null,
				currency: (total?.price_unit ?? 'usd').toUpperCase(),
				callsPrice: calls ? Number(calls.price) : null,
				callsMinutes: calls ? Number(calls.usage) : null,
				numbersPrice: numbers ? Number(numbers.price) : null
			};
		} catch (e) {
			out.twilioMonthError = e instanceof Error ? e.message : String(e);
		}
	}
	if (config.elevenKey) {
		try {
			const res = await fetch(`${config.elevenApi}/v1/user/subscription`, { headers: { 'xi-api-key': config.elevenKey }, signal: AbortSignal.timeout(10_000) });
			if (!res.ok) throw new Error(res.status === 401 ? 'la clave no tiene permiso para leer la cuenta (user_read)' : `ElevenLabs ${res.status}`);
			const d = (await res.json()) as { tier?: string; character_count?: number; character_limit?: number; next_character_count_reset_unix?: number };
			out.eleven = {
				tier: d.tier ?? null,
				used: d.character_count ?? null,
				limit: d.character_limit ?? null,
				resetAt: d.next_character_count_reset_unix ? d.next_character_count_reset_unix * 1000 : null
			};
		} catch (e) {
			out.elevenError = e instanceof Error ? e.message : String(e);
		}
	}
	return out;
}

// ---- Llamadas en tu nombre (conversación con otra persona) ---------------------------

type AgentCall = AgentTask & { sid: string | null; createdAt: number; connected: boolean; reported: boolean };
const agents = new Map<string, AgentCall>();

export async function placeAgentCall(input: { id: string; to: string; name?: string | null; goal: string; info?: string }): Promise<AgentCall> {
	const missing = outboundMissing();
	if (missing.length) throw new OutboundError(`Falta configurar: ${missing.join(', ')}`, 503);
	const to = messageNumber(input.to);
	const goal = input.goal.trim().slice(0, 1500);
	if (!goal) throw new OutboundError('Falta para qué llamo', 400);
	if (!/^[\w-]{6,40}$/.test(input.id)) throw new OutboundError('id no válido', 400);
	const now = Date.now();
	await underLimit(now);
	for (const [k, v] of agents) if (now - v.createdAt > 60 * 60_000) agents.delete(k);
	const call: AgentCall = {
		id: input.id,
		to,
		name: input.name?.trim().slice(0, 80) || null,
		goal,
		info: (input.info ?? '').trim().slice(0, 1500),
		contact: config.twilioOwners[0] ?? '',
		sid: null,
		createdAt: now,
		connected: false,
		reported: false
	};
	agents.set(call.id, call);
	// Claude arranca y escribe la frase del motivo mientras suena (ahorra el arranque al descolgar)
	call.prep = prepareAgent(call);
	const base = config.twilioPublicUrl;
	try {
		call.sid = await createCall(
			new URLSearchParams({
				To: to,
				From: config.twilioNumber,
				Url: `${base}/twilio/agent?id=${call.id}`,
				Method: 'POST',
				StatusCallback: `${base}/twilio/status?id=${call.id}`,
				StatusCallbackMethod: 'POST',
				// Si salta un contestador, no se habla con él
				MachineDetection: 'Enable',
				Timeout: '30'
			})
		);
	} catch (e) {
		agents.delete(call.id);
		call.prep?.session.kill();
		throw e;
	}
	recent.push(now);
	console.log(`[teléfono] llamada en tu nombre a ${to.slice(0, 6)}…${to.slice(-3)}: ${goal.slice(0, 80)}`);
	return call;
}

export const agentById = (id: string | null) => (id ? (agents.get(id) ?? null) : null);

/** No se ha podido hablar (no lo cogen, comunica, contestador…): el dashboard te lo cuenta. */
export function agentFailed(call: AgentCall, why: string) {
	if (call.connected || call.reported) return;
	call.reported = true;
	if (call.prep && !call.prep.adopted) call.prep.session.kill();
	console.log(`[teléfono] llamada en tu nombre sin hablar (${why})`);
	callDash('agent_call_result', { id: call.id, status: 'failed', why, transcript: '' }, 10_000).catch((e) =>
		console.warn('[teléfono] no pude avisar al dashboard:', e instanceof Error ? e.message : e)
	);
	if (call.sid) reportTwilioCost(call.sid, 'llamada_agente', `agente:${call.id}`);
}
