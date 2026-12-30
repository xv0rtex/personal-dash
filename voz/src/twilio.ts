// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Teléfono con Twilio. Es lo único que va publicado a internet, en su propio puerto
// (TWILIO_PORT), separado del resto del servicio:
//   POST /twilio/voice      Twilio avisa de una llamada: se pide el PIN siempre, también a tu número
//   POST /twilio/pin        el PIN marcado
//   POST /twilio/outbound   has descolgado una llamada de Claude (o ha saltado el buzón)
//   POST /twilio/message    han descolgado un recado de Claude a otro número
//   POST /twilio/agent      han descolgado una llamada que Claude hace en tu nombre
//   POST /twilio/status     cómo acabó una llamada de Claude (no contestada, ocupado…)
//   GET  /twilio/audio/…    los avisos con la voz de Charlie («Marca el PIN»…)
//   WS   /twilio/stream     el audio de la llamada (con un billete de un solo uso)
// Todo lo que llega por HTTP se comprueba con la firma de Twilio (X-Twilio-Signature).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WebSocketServer } from 'ws';
import { config, normalizePhone } from './config.js';
import { signTicket } from './ticket.js';
import { callDash } from './dash.js';
import { phoneCall } from './phone.js';
import { activeCall, prepareInbound } from './call.js';
import { logUsage } from './spent.js';
import { defaultVoice, synthesizeMp3 } from './tts.js';
import { agentById, agentFailed, messageById, messageFile, messageResult, messageScript, missed, outboundById } from './outbound.js';

const PROMPTS = {
	pin: 'Hola. Marca el PIN, por favor.',
	retry: 'Ese no es. Prueba otra vez.',
	bye: 'Lo siento, no puedo atenderte. Adiós.',
	nopin: 'Falta poner el PIN del teléfono en el servidor. Adiós.'
} as const;
type PromptKey = keyof typeof PROMPTS;

const MAX_TRIES = 3; // por llamada
const LOCK_AFTER = 5; // PIN fallidos en una hora → se bloquea el PIN
const LOCK_WINDOW = 60 * 60_000;

const prompts = new Map<PromptKey, string>(); // aviso → fichero mp3 ya generado
// Los fallos desde tu número van aparte: si no, un desconocido probando te dejaría una hora sin poder
// llamar. Quien falsifique tu número tiene el mismo tope que los demás.
const failures: Record<'owner' | 'other', number[]> = { owner: [], other: [] };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const mask = (n: string) => (n.length > 4 ? `${n.slice(0, 3)}…${n.slice(-3)}` : n || '(oculto)');

// ---- Avisos con la voz de las llamadas -------------------------------------------

async function preparePrompts() {
	const voice = await defaultVoice();
	const dir = join(config.dataDir, 'avisos');
	await mkdir(dir, { recursive: true });
	for (const [key, text] of Object.entries(PROMPTS) as [PromptKey, string][]) {
		const hash = createHash('sha256').update(`${voice}|${config.elevenModel}|${text}`).digest('hex').slice(0, 12);
		const file = `${key}-${hash}.mp3`;
		try {
			await access(join(dir, file));
		} catch {
			try {
				await writeFile(join(dir, file), await synthesizeMp3(text, voice));
				logUsage('llamada_tel', `avisos:${hash}`, [{ service: 'tts', model: config.elevenModel, units: text.length }]);
			} catch (e) {
				console.warn(`[teléfono] no pude generar el aviso «${key}», usaré la voz de Twilio:`, e instanceof Error ? e.message : e);
				continue;
			}
		}
		prompts.set(key, file);
	}
}

/** El aviso con Charlie si está listo; si no, la voz de Twilio. */
function say(key: PromptKey) {
	const file = prompts.get(key);
	return file ? `<Play>${esc(`${config.twilioPublicUrl}/twilio/audio/${file}`)}</Play>` : `<Say language="es-ES">${esc(PROMPTS[key])}</Say>`;
}

// ---- TwiML -----------------------------------------------------------------------

const twiml = (body: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`;

function connect(outboundId?: string, agentId?: string) {
	const url = `${config.twilioPublicUrl.replace(/^https:/, 'wss:')}/twilio/stream`;
	const extra =
		(outboundId ? `<Parameter name="outbound" value="${esc(outboundId)}"/>` : '') + (agentId ? `<Parameter name="agent" value="${esc(agentId)}"/>` : '');
	// Nada después de <Connect>: cuando cerramos el stream, Twilio cuelga
	return `<Connect><Stream url="${esc(url)}"><Parameter name="ticket" value="${esc(signTicket())}"/>${extra}</Stream></Connect>`;
}

function askPin(attempt: number) {
	const action = `${config.twilioPublicUrl}/twilio/pin?n=${attempt}`;
	return (
		`<Gather input="dtmf" numDigits="${config.twilioPin.length}" timeout="10" action="${esc(action)}" method="POST" actionOnEmptyResult="true">` +
		say(attempt === 1 ? 'pin' : 'retry') +
		`</Gather>${say('bye')}<Hangup/>`
	);
}

// ---- Seguridad ---------------------------------------------------------------------

/** Firma de Twilio: HMAC-SHA1 de la URL completa + parámetros ordenados, con el Auth Token. */
function signedByTwilio(req: IncomingMessage, params: Record<string, string>): boolean {
	const sig = req.headers['x-twilio-signature'];
	if (typeof sig !== 'string' || params.AccountSid !== config.twilioAccountSid) return false;
	const data =
		config.twilioPublicUrl +
		(req.url ?? '') +
		Object.keys(params)
			.sort()
			.map((k) => k + params[k])
			.join('');
	const expected = createHmac('sha1', config.twilioAuthToken).update(data, 'utf8').digest();
	const given = Buffer.from(sig, 'base64');
	return given.length === expected.length && timingSafeEqual(given, expected);
}

function pinOk(digits: string) {
	const a = createHash('sha256').update(digits).digest();
	const b = createHash('sha256').update(config.twilioPin).digest();
	return timingSafeEqual(a, b);
}

// Anti-reenvío: la firma de Twilio no lleva fecha, así que una petición firmada capturada
// se podría reenviar. Cada paso de cada llamada (CallSid) solo vale una vez.
const seen = new Map<string, number>();
function firstTime(key: string): boolean {
	const now = Date.now();
	for (const [k, t] of seen) if (now - t > 6 * 3_600_000) seen.delete(k);
	if (seen.has(key)) return false;
	seen.set(key, now);
	return true;
}

function pinLocked(list: number[]) {
	const now = Date.now();
	while (list.length && list[0] < now - LOCK_WINDOW) list.shift();
	return list.length >= LOCK_AFTER;
}

// ---- HTTP ----------------------------------------------------------------------------

function readForm(req: IncomingMessage): Promise<Record<string, string> | null> {
	return new Promise((resolve) => {
		const chunks: Buffer[] = [];
		let size = 0;
		req.on('data', (c: Buffer) => {
			size += c.length;
			if (size > 64 * 1024) {
				resolve(null);
				req.destroy();
			} else chunks.push(c);
		});
		req.on('end', () => resolve(Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))));
		req.on('error', () => resolve(null));
	});
}

function reply(res: ServerResponse, body: string) {
	res.writeHead(200, { 'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store' });
	res.end(twiml(body));
}

async function handle(req: IncomingMessage, res: ServerResponse) {
	const url = new URL(req.url ?? '/', 'http://x');
	const notFound = () => {
		res.writeHead(404, { 'content-type': 'text/plain' });
		res.end('');
	};

	// Los avisos de audio: solo los que hemos generado nosotros
	if (req.method === 'GET' && url.pathname.startsWith('/twilio/audio/')) {
		const file = url.pathname.slice('/twilio/audio/'.length);
		const recado = messageFile(file);
		if (!recado && ![...prompts.values()].includes(file)) return notFound();
		const data = await readFile(join(config.dataDir, recado ? 'recados' : 'avisos', file)).catch(() => null);
		if (!data) return notFound();
		res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': data.length, 'cache-control': 'public, max-age=31536000, immutable' });
		res.end(data);
		return;
	}

	const routes = ['/twilio/voice', '/twilio/pin', '/twilio/outbound', '/twilio/message', '/twilio/agent', '/twilio/status'];
	if (req.method !== 'POST' || !routes.includes(url.pathname)) return notFound();
	const params = await readForm(req);
	if (!params) return notFound();
	if (!signedByTwilio(req, params)) {
		console.warn(`[teléfono] petición sin firma válida de Twilio en ${url.pathname} (¿TWILIO_PUBLIC_URL o TWILIO_AUTH_TOKEN mal?)`);
		res.writeHead(403, { 'content-type': 'text/plain' });
		res.end('');
		return;
	}
	const step = url.pathname === '/twilio/pin' ? `pin:${url.searchParams.get('n') ?? '1'}` : url.pathname;
	if (url.pathname !== '/twilio/status' && !firstTime(`${params.CallSid ?? ''}|${step}`)) {
		console.warn(`[teléfono] petición repetida de Twilio en ${url.pathname} (¿reenviada?): la ignoro`);
		return reply(res, '<Hangup/>');
	}

	// ---- Llamadas de Claude ----
	if (url.pathname === '/twilio/outbound') {
		const call = outboundById(url.searchParams.get('id'));
		if (!call || call.sid !== params.CallSid) return reply(res, '<Hangup/>');
		// Con detección de contestador: human, machine_start, fax o unknown (si no lo tiene claro, se habla)
		const by = params.AnsweredBy ?? 'unknown';
		if (by.startsWith('machine') || by === 'fax') {
			missed(call, 'buzón de voz');
			return reply(res, '<Hangup/>');
		}
		call.connected = true;
		console.log(`[teléfono] has descolgado la llamada de Claude (${call.kind})`);
		return reply(res, connect(call.id));
	}
	// ---- Recados a otros números: suena una vez (con el «repito») y se cuelga, sin conversación ----
	if (url.pathname === '/twilio/message') {
		const m = messageById(url.searchParams.get('id'));
		if (!m || m.sid !== params.CallSid) return reply(res, '<Hangup/>');
		m.answered = true;
		const audio = m.file
			? `<Play>${esc(`${config.twilioPublicUrl}/twilio/audio/${m.file}`)}</Play>`
			: `<Say language="es-ES">${esc(messageScript(m.text))}</Say>`;
		return reply(res, `<Pause length="1"/>${audio}<Hangup/>`);
	}
	// ---- En tu nombre: si contesta una persona, conversación con Claude ----
	if (url.pathname === '/twilio/agent') {
		const a = agentById(url.searchParams.get('id'));
		if (!a || a.sid !== params.CallSid) return reply(res, '<Hangup/>');
		const by = params.AnsweredBy ?? 'unknown';
		if (by.startsWith('machine') || by === 'fax') {
			agentFailed(a, 'ha saltado un contestador');
			return reply(res, '<Hangup/>');
		}
		a.connected = true;
		return reply(res, connect(undefined, a.id));
	}
	if (url.pathname === '/twilio/status') {
		const st = params.CallStatus ?? '';
		const ag = agentById(url.searchParams.get('id'));
		if (ag) {
			if (['busy', 'no-answer', 'failed', 'canceled'].includes(st))
				agentFailed(ag, { busy: 'comunicaba', 'no-answer': 'no lo han cogido', failed: 'ha fallado', canceled: 'cancelada' }[st]!);
			res.writeHead(204);
			res.end();
			return;
		}
		const m = messageById(url.searchParams.get('id'));
		if (m) {
			if (['completed', 'busy', 'no-answer', 'failed', 'canceled'].includes(st)) messageResult(m, st);
			res.writeHead(204);
			res.end();
			return;
		}
		const call = outboundById(url.searchParams.get('id'));
		if (call && ['busy', 'no-answer', 'failed', 'canceled'].includes(st)) missed(call, { busy: 'ocupado', 'no-answer': 'no lo has cogido', failed: 'ha fallado', canceled: 'cancelada' }[st]!);
		res.writeHead(204);
		res.end();
		return;
	}

	const from = normalizePhone(params.From ?? '');
	// El número que llama se puede falsificar: no abre nada, solo decide en qué cuenta van los fallos
	const owner = config.twilioOwners.includes(from);
	const fails = failures[owner ? 'owner' : 'other'];

	if (url.pathname === '/twilio/voice') {
		if (owner && !config.twilioPin) {
			console.warn('[teléfono] llamada rechazada de tu número: falta TWILIO_PIN en el .env');
			return reply(res, `${say('nopin')}<Hangup/>`);
		}
		if (!config.twilioPin || pinLocked(fails)) {
			console.warn(`[teléfono] llamada rechazada de ${mask(from)}${config.twilioPin ? ' (PIN bloqueado por intentos fallidos)' : ''}`);
			return reply(res, '<Reject/>');
		}
		console.log(`[teléfono] llamada de ${mask(from)}: pido PIN`);
		return reply(res, askPin(1));
	}

	// /twilio/pin
	if (!config.twilioPin || pinLocked(fails)) return reply(res, `${say('bye')}<Hangup/>`);
	const attempt = Math.max(1, Math.min(MAX_TRIES, Number(url.searchParams.get('n')) || 1));
	const digits = (params.Digits ?? '').replace(/\D/g, '');
	if (digits && pinOk(digits)) {
		console.log(`[teléfono] PIN correcto desde ${mask(from)}`);
		// Claude arranca ya, mientras Twilio conecta el audio
		if (!activeCall()) prepareInbound();
		return reply(res, connect());
	}
	if (digits) {
		fails.push(Date.now());
		console.warn(`[teléfono] PIN incorrecto desde ${mask(from)} (${fails.length}/${LOCK_AFTER} en la última hora)`);
		// Te avisa por Telegram de cada fallo (si alguien está probando, lo sabes al momento)
		callDash('pin_failed', { from: mask(from), count: fails.length, locked: pinLocked(fails) }, 5000).catch(() => {});
	}
	if (attempt >= MAX_TRIES || pinLocked(fails)) return reply(res, `${say('bye')}<Hangup/>`);
	return reply(res, askPin(attempt + 1));
}

export function startTwilio() {
	const server = createServer((req, res) => {
		handle(req, res).catch((e) => {
			console.error('[teléfono]', e);
			if (!res.headersSent) res.writeHead(500);
			res.end();
		});
	});
	const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
	server.on('upgrade', (req, socket, head) => {
		socket.on('error', () => socket.destroy());
		// Con una dirección imposible («//») URL salta y tumbaría el proceso: se trata como cualquier otra que no existe
		if (!URL.canParse(req.url ?? '/', 'http://x') || new URL(req.url ?? '/', 'http://x').pathname !== '/twilio/stream') {
			socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
			socket.destroy();
			return;
		}
		// El billete de un solo uso va dentro del stream (mensaje «start»): lo comprueba phoneCall
		wss.handleUpgrade(req, socket, head, (ws) => phoneCall(ws));
	});
	server.listen(config.twilioPort, config.host, () =>
		console.log(`[teléfono] escuchando en ${config.host}:${config.twilioPort} (público en ${config.twilioPublicUrl})`)
	);
	preparePrompts().catch((e) => console.warn('[teléfono] avisos:', e instanceof Error ? e.message : e));
	return server;
}
