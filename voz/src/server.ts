// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Servidor de voz (solo red local, a través del dashboard):
//   GET  /health     diagnóstico
//   POST /outbound   el dashboard pide que Claude te llame (firmado con VOICE_SECRET)
//   POST /message    el dashboard pide un recado a otro número (firmado con VOICE_SECRET)
//   GET  /usage      saldo de Twilio y créditos de ElevenLabs (firmado con VOICE_SECRET)
//   POST /agent      el dashboard pide una llamada en tu nombre a otra persona (firmado)
//   GET  /recordings              grabaciones de las llamadas (firmado)
//   GET|DELETE /recordings/X.wav  escuchar (con Range, para saltar) o borrar una (firmado)
//   POST /assist     una frase desde un altavoz de casa (Home Assistant, vía el dashboard; firmado)
//   WS   /call       llamadas desde la web
// El teléfono (lo único público) va aparte, en twilio.ts.
import { createServer } from 'node:http';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { WebSocketServer } from 'ws';
import { config, missingConfig, outboundMissing, twilioMissing } from './config.js';
import { accountUsage, OutboundError, placeAgentCall, placeCall, placeMessageCall } from './outbound.js';
import { verifyTicket } from './ticket.js';
import { activeCall } from './call.js';
import { webCall } from './web.js';
import { startTwilio } from './twilio.js';
import { startUsage } from './spent.js';
import { startSettings } from './settings.js';
import { createReadStream, statSync } from 'node:fs';
import { deleteRecording, listRecordings, pruneRecordings, recordingPath } from './record.js';
import { closeAllAssist, handleAssist } from './assist.js';
import { speakMp3 } from './tts.js';

const missing = missingConfig();
if (missing.length) console.warn(`[voz] Falta configurar: ${missing.join(', ')}`);
const phoneMissing = twilioMissing();
const phone = phoneMissing === null ? 'desactivado' : phoneMissing.length ? `falta ${phoneMissing.join(', ')}` : 'ok';
if (phoneMissing?.length) console.warn(`[teléfono] Falta configurar: ${phoneMissing.join(', ')}`);
else if (phone === 'ok' && !config.twilioPin) console.warn('[teléfono] Falta TWILIO_PIN: sin él no puedes llamar tú (el PIN se pide siempre)');
else if (phone === 'ok' && config.twilioPin.length < 6) console.warn('[teléfono] TWILIO_PIN tiene menos de 6 cifras: mejor uno más largo');

// ---- Diagnóstico ----------------------------------------------------------------
// El dashboard llama a /health con una firma del secreto para saber si todo encaja.
let mcpCheck: { at: number; result: string } | null = null;

async function checkMcp(): Promise<string> {
	if (mcpCheck && Date.now() - mcpCheck.at < 30_000) return mcpCheck.result;
	let result = 'ok';
	try {
		const res = await fetch(config.mcpUrl, {
			method: 'POST',
			headers: { authorization: `Bearer ${config.secret}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
			signal: AbortSignal.timeout(5000)
		});
		if (res.status === 401) result = 'el dashboard rechaza VOICE_SECRET (no coincide)';
		else if (!res.ok) result = `el dashboard responde ${res.status} en ${config.mcpUrl}`;
		else {
			const data = (await res.json().catch(() => null)) as { result?: { tools?: unknown[] } } | null;
			if (!data?.result?.tools?.length) result = `${config.mcpUrl} no parece el MCP del dashboard`;
		}
	} catch (e) {
		result = `no llego al dashboard en ${config.mcpUrl} (${e instanceof Error ? e.message : e})`;
	}
	mcpCheck = { at: Date.now(), result };
	return result;
}

let claudeCheck: string | null = null;
function checkClaude(): string {
	if (claudeCheck) return claudeCheck;
	const r = spawnSync(config.claudeBin, ['--version'], { timeout: 10_000, encoding: 'utf8' });
	claudeCheck = r.error ? `no encuentro Claude Code (${config.claudeBin})` : r.status === 0 ? 'ok' : `Claude Code falla: ${(r.stderr || '').slice(0, 120)}`;
	if (!config.claudeToken && !process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_BASE_URL && claudeCheck === 'ok') claudeCheck = 'falta CLAUDE_CODE_OAUTH_TOKEN';
	return claudeCheck;
}

/** Números de un solo uso ya vistos (para que una firma no se pueda reutilizar) */
const seenNonces = new Map<string, number>();
const SIG_WINDOW_S = 300;

/**
 * ¿La petición viene del dashboard? Firma «ts.nonce.HMAC(qué:ts:nonce)»: vale 5 minutos y una sola
 * vez (auditoría M8). Antes era un token fijo por propósito, que servía para siempre si se veía.
 */
function signedBy(header: string | undefined, what = 'health'): boolean | null {
	if (!header?.startsWith('Bearer ')) return null;
	const [ts, nonce, sig] = header.slice(7).split('.');
	if (!ts || !nonce || !sig || !/^\d{9,11}$/.test(ts) || nonce.length < 12 || nonce.length > 64) return false;
	const now = Math.floor(Date.now() / 1000);
	if (Math.abs(now - Number(ts)) > SIG_WINDOW_S) return false;
	const expected = createHmac('sha256', config.secret).update(`${what}:${ts}:${nonce}`).digest();
	let given: Buffer;
	try {
		given = Buffer.from(sig, 'base64url');
	} catch {
		return false;
	}
	if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
	// Una sola vez
	for (const [n, at] of seenNonces) if (at < now - 2 * SIG_WINDOW_S) seenNonces.delete(n);
	if (seenNonces.has(nonce)) return false;
	seenNonces.set(nonce, now);
	return true;
}

const server = createServer(async (req, res) => {
	if (req.url === '/health') {
		const secretOk = signedBy(req.headers.authorization);
		const body: Record<string, unknown> = { ok: !missing.length, busy: !!activeCall(), missing, origin: config.allowedOrigin };
		if (secretOk !== null) body.secretOk = secretOk;
		// El detalle (MCP, Claude) solo para quien demuestra conocer el secreto
		if (secretOk) {
			body.mcp = config.mcpUrl ? await checkMcp() : 'falta DASH_MCP_URL';
			body.claude = checkClaude();
			body.phone = phone === 'ok' && !config.twilioPin ? 'falta TWILIO_PIN' : phone;
			const out = outboundMissing();
			body.outbound = out.length ? `falta ${out.join(', ')}` : 'ok';
		}
		res.writeHead(missing.length ? 503 : 200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
		res.end(JSON.stringify(body));
		return;
	}
	if (req.url === '/assist' && req.method === 'POST') {
		if (signedBy(req.headers.authorization, 'assist') !== true) {
			res.writeHead(401, { 'content-type': 'application/json' });
			return res.end(JSON.stringify({ error: 'Firma no válida' }));
		}
		let input: Record<string, unknown>;
		try {
			const chunks: Buffer[] = [];
			for await (const c of req) chunks.push(c as Buffer);
			input = JSON.parse(Buffer.concat(chunks).toString('utf8').slice(0, 20_000));
		} catch {
			res.writeHead(400, { 'content-type': 'application/json' });
			return res.end(JSON.stringify({ error: 'JSON no válido' }));
		}
		return handleAssist(input, res).catch((e) => {
			console.error('[altavoz]', e);
			if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' });
			res.end(JSON.stringify({ error: 'No he podido contestar.' }) + '\n');
		});
	}
	// El dashboard: un texto (el resumen de noticias) leído con la voz de TARS, en MP3
	if (req.url === '/speak' && req.method === 'POST') {
		if (signedBy(req.headers.authorization, 'speak') !== true) {
			res.writeHead(401, { 'content-type': 'application/json' });
			return res.end(JSON.stringify({ error: 'Firma no válida' }));
		}
		try {
			const chunks: Buffer[] = [];
			for await (const c of req) chunks.push(c as Buffer);
			const input = JSON.parse(Buffer.concat(chunks).toString('utf8').slice(0, 40_000)) as { text?: string };
			const text = String(input.text ?? '').trim().slice(0, 8000);
			if (!text) {
				res.writeHead(400, { 'content-type': 'application/json' });
				return res.end(JSON.stringify({ error: 'Sin texto' }));
			}
			const r = await speakMp3(text);
			res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': r.audio.length, 'x-tts-model': r.model, 'x-tts-chars': String(r.chars), 'cache-control': 'no-store' });
			return res.end(r.audio);
		} catch (e) {
			console.error('[voz] /speak:', e instanceof Error ? e.message : e);
			if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
			return res.end(JSON.stringify({ error: e instanceof Error ? e.message : 'No he podido ponerle voz' }));
		}
	}
	if (req.url === '/outbound' && req.method === 'POST') {
		const reply = (status: number, body: Record<string, unknown>) => {
			res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
			res.end(JSON.stringify(body));
		};
		if (signedBy(req.headers.authorization, 'outbound') !== true) return reply(401, { error: 'Firma no válida' });
		if (activeCall()) return reply(409, { error: 'Ya estás en una llamada' });
		let input: { reason?: string; kind?: string };
		try {
			const chunks: Buffer[] = [];
			for await (const c of req) chunks.push(c as Buffer);
			input = JSON.parse(Buffer.concat(chunks).toString('utf8').slice(0, 20_000));
		} catch {
			return reply(400, { error: 'JSON no válido' });
		}
		try {
			const call = await placeCall({ reason: String(input.reason ?? ''), kind: input.kind });
			return reply(200, { ok: true, id: call.id });
		} catch (e) {
			const status = e instanceof OutboundError ? e.status : 500;
			if (status === 500) console.error('[teléfono] no he podido llamar:', e);
			else console.warn(`[teléfono] no he podido llamar (${status}): ${e instanceof Error ? e.message : e}`);
			return reply(status, { error: e instanceof Error ? e.message : String(e) });
		}
	}
	// Saldo de Twilio y créditos de ElevenLabs, para Ajustes › Consumo (firmado)
	if (req.url === '/usage' && req.method === 'GET') {
		if (signedBy(req.headers.authorization, 'usage') !== true) {
			res.writeHead(401, { 'content-type': 'application/json' });
			res.end('{"error":"Firma no válida"}');
			return;
		}
		res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
		res.end(JSON.stringify(await accountUsage()));
		return;
	}
	// Grabaciones de las llamadas, para escucharlas desde Ajustes › Consumo (firmado)
	if (req.url === '/recordings' || req.url?.startsWith('/recordings/')) {
		const fail = (status: number, msg: string) => {
			res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
			res.end(JSON.stringify({ error: msg }));
		};
		if (signedBy(req.headers.authorization, 'recordings') !== true) return fail(401, 'Firma no válida');
		if (req.url === '/recordings') {
			if (req.method !== 'GET') return fail(405, 'Método no permitido');
			res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
			res.end(JSON.stringify(listRecordings()));
			return;
		}
		const file = decodeURIComponent(req.url.slice('/recordings/'.length)).replace(/\.wav$/, '');
		const path = recordingPath(file);
		if (!path) return fail(404, 'No existe esa grabación');
		if (req.method === 'DELETE') {
			deleteRecording(file);
			res.writeHead(200, { 'content-type': 'application/json' });
			res.end('{"ok":true}');
			return;
		}
		if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'Método no permitido');
		const size = statSync(path).size;
		const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
		const head = { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=3600' };
		if (range && (range[1] || range[2])) {
			let start = range[1] ? Number(range[1]) : size - Number(range[2]);
			let end = range[1] && range[2] ? Number(range[2]) : size - 1;
			start = Math.max(0, start);
			end = Math.min(size - 1, end);
			if (start > end) {
				res.writeHead(416, { 'content-range': `bytes */${size}` });
				res.end();
				return;
			}
			res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
			if (req.method === 'HEAD') return res.end();
			createReadStream(path, { start, end }).pipe(res);
			return;
		}
		res.writeHead(200, { ...head, 'content-length': size });
		if (req.method === 'HEAD') return res.end();
		createReadStream(path).pipe(res);
		return;
	}
	if (req.url === '/agent' && req.method === 'POST') {
		const reply = (status: number, body: Record<string, unknown>) => {
			res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
			res.end(JSON.stringify(body));
		};
		if (signedBy(req.headers.authorization, 'agent') !== true) return reply(401, { error: 'Firma no válida' });
		let input: { id?: string; to?: string; name?: string; goal?: string; info?: string };
		try {
			const chunks: Buffer[] = [];
			for await (const c of req) chunks.push(c as Buffer);
			input = JSON.parse(Buffer.concat(chunks).toString('utf8').slice(0, 20_000));
		} catch {
			return reply(400, { error: 'JSON no válido' });
		}
		try {
			const call = await placeAgentCall({ id: String(input.id ?? ''), to: String(input.to ?? ''), name: input.name ?? null, goal: String(input.goal ?? ''), info: String(input.info ?? '') });
			return reply(200, { ok: true, id: call.id, to: call.to });
		} catch (e) {
			const status = e instanceof OutboundError ? e.status : 500;
			console.warn(`[teléfono] no he podido llamar en tu nombre (${status}): ${e instanceof Error ? e.message : e}`);
			return reply(status, { error: e instanceof Error ? e.message : String(e) });
		}
	}
	if (req.url === '/message' && req.method === 'POST') {
		const reply = (status: number, body: Record<string, unknown>) => {
			res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
			res.end(JSON.stringify(body));
		};
		if (signedBy(req.headers.authorization, 'message') !== true) return reply(401, { error: 'Firma no válida' });
		let input: { to?: string; text?: string };
		try {
			const chunks: Buffer[] = [];
			for await (const c of req) chunks.push(c as Buffer);
			input = JSON.parse(Buffer.concat(chunks).toString('utf8').slice(0, 20_000));
		} catch {
			return reply(400, { error: 'JSON no válido' });
		}
		try {
			const call = await placeMessageCall({ to: String(input.to ?? ''), text: String(input.text ?? '') });
			return reply(200, { ok: true, id: call.id, to: call.to });
		} catch (e) {
			const status = e instanceof OutboundError ? e.status : 500;
			console.warn(`[teléfono] no he podido llamar para el recado (${status}): ${e instanceof Error ? e.message : e}`);
			return reply(status, { error: e instanceof Error ? e.message : String(e) });
		}
	}
	res.writeHead(404, { 'content-type': 'text/plain' });
	res.end('voz');
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
// Latidos para detectar conexiones muertas (túnel, móvil que pierde cobertura…)
const alive = new WeakMap<object, boolean>();

server.on('upgrade', (req, socket, head) => {
	const reject = (code: number, msg: string) => {
		socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\n\r\n`);
		socket.destroy();
	};
	socket.on('error', () => socket.destroy());
	// Una dirección imposible («//») hace saltar a URL: sin capturarla, tumbaría el proceso entero
	if (!URL.canParse(req.url ?? '/', 'http://x')) return reject(400, 'Bad Request');
	const url = new URL(req.url ?? '/', 'http://x');
	if (url.pathname !== '/call') return reject(404, 'Not Found');
	if (missing.length) return reject(503, 'Service Unavailable');
	// Solo desde el dashboard y con un billete recién firmado por él
	if (req.headers.origin !== config.allowedOrigin) {
		console.warn(`[voz] llamada rechazada: origen ${req.headers.origin ?? '(ninguno)'} ≠ ALLOWED_ORIGIN ${config.allowedOrigin}`);
		return reject(403, 'Forbidden');
	}
	if (!verifyTicket(url.searchParams.get('ticket'))) {
		console.warn('[voz] llamada rechazada: billete no válido (¿VOICE_SECRET distinto en los dos .env?)');
		return reject(401, 'Unauthorized');
	}
	wss.handleUpgrade(req, socket, head, (ws) => {
		alive.set(ws, true);
		ws.on('pong', () => alive.set(ws, true));
		webCall(ws);
	});
});

setInterval(() => {
	for (const ws of wss.clients) {
		if (!alive.get(ws)) {
			ws.terminate();
			continue;
		}
		alive.set(ws, false);
		ws.ping();
	}
}, 20_000).unref();

server.listen(config.port, config.host, () => {
	console.log(`[voz] escuchando en ${config.host}:${config.port}`);
	// El modelo con el que empiezan las llamadas se elige en la web (Ajustes › Llamadas)
	startSettings();
	// Lo gastado que no llegó a apuntarse la última vez
	startUsage();
	// Las grabaciones viejas se borran solas (los días se eligen en Ajustes › Llamadas)
	setTimeout(() => pruneRecordings(), 60_000).unref();
	setInterval(() => pruneRecordings(), 3_600_000).unref();
});

const phoneServer = phone === 'ok' && !missing.length ? startTwilio() : null;
if (!phoneServer && phone === 'ok') console.warn('[teléfono] no arranca hasta que el resto de la configuración esté completa');

for (const sig of ['SIGTERM', 'SIGINT'] as const) {
	process.on(sig, () => {
		activeCall()?.end('el servidor se reinicia');
		closeAllAssist();
		server.close();
		phoneServer?.close();
		setTimeout(() => process.exit(0), 500).unref();
	});
}
