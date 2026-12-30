// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Hablar con Claude desde un altavoz de casa (Home Assistant Assist): Home Assistant pasa tu voz
// a texto, nos manda la frase y lee en voz alta lo que contestamos (con su propio texto a voz).
//
//   POST /assist  { text, conversation_id, device? }   (firmado con VOICE_SECRET, «assist»)
//   → NDJSON en streaming:  {"delta":"…"} … {"done":true,"text":"…"}  o  {"error":"…"}
//
// Cada conversación de Home Assistant tiene su propia sesión de Claude Code abierta, así no se
// paga el arranque en cada frase y recuerda lo hablado. Tras unos minutos sin hablar se cierra,
// se guarda en el dashboard (memoria y Llamadas) y se apunta lo gastado.
import type { ServerResponse } from 'node:http';
import { logUsage } from './spent.js';
import { ClaudeSession, type ModelUsage } from './claude.js';
import { config } from './config.js';
import { callDash } from './dash.js';
import { systemPrompt } from './call.js';

/** Sin hablar este tiempo, la conversación se da por terminada */
const IDLE_MS = 5 * 60_000;
/** Una respuesta no puede tardar más que esto (Home Assistant se queda esperando) */
const TURN_MAX_MS = 60_000;
const MAX_SESSIONS = 4;

/** Las búsquedas web acaban con «Fuentes:» y enlaces: eso no se lee */
const SOURCES = /(^|\n)\s*(#+\s*)?(\*\*)?(sources?|fuentes?)(\*\*)?\s*:/i;
const HOLD = 16; // lo último no se manda hasta estar seguros de que no empieza «Fuentes:»

type Conv = {
	id: string;
	session: ClaudeSession;
	started: number;
	last: number;
	transcript: string[];
	busy: boolean;
	contextSent: boolean;
	timer: NodeJS.Timeout | null;
	usage: Record<string, ModelUsage>;
	/** Respuestas cortadas a medias */
	cut: { model: string; u: ModelUsage }[];
};

const convs = new Map<string, Conv>();

function hm(d: Date) {
	return new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: config.timezone }).format(d);
}

/** Claude Code da el total de la sesión: se suma una vez, al cerrarla */
function foldUsage(c: Conv) {
	for (const { model, u } of c.session.takeUsage()) {
		if (u.costUsd === null) {
			c.cut.push({ model, u });
			continue;
		}
		const t = (c.usage[model] ??= { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, costUsd: 0 });
		t.input += u.input;
		t.output += u.output;
		t.cacheRead += u.cacheRead;
		t.cacheWrite += u.cacheWrite;
		t.costUsd = (t.costUsd ?? 0) + u.costUsd;
	}
}

/** Se acabó: cerrar Claude, guardar la conversación y apuntar lo gastado. */
function finish(c: Conv, why: string) {
	if (convs.get(c.id) !== c) return;
	convs.delete(c.id);
	if (c.timer) clearTimeout(c.timer);
	foldUsage(c);
	c.session.close();
	console.log(`[altavoz] conversación terminada (${why}): ${c.transcript.length} frases`);
	if (c.transcript.length)
		callDash('log_call', { via: 'altavoz', started_at: c.started, ended_at: c.last, transcript: c.transcript.slice(-200).join('\n') }, 10_000).catch((e) =>
			console.warn('[altavoz] no pude guardar la conversación:', e instanceof Error ? e.message : e)
		);
	const events = [...Object.entries(c.usage).map(([model, u]) => ({ model, u })), ...c.cut].map(({ model, u }) => ({
		service: 'claude',
		model,
		input_tokens: u.input,
		output_tokens: u.output,
		cache_read: u.cacheRead,
		cache_write: u.cacheWrite,
		cost_usd: u.costUsd,
		subscription: !!config.claudeToken
	}));
	logUsage('altavoz', `altavoz:${c.started}`, events);
}

function touch(c: Conv) {
	c.last = Date.now();
	if (c.timer) clearTimeout(c.timer);
	c.timer = setTimeout(() => finish(c, 'sin hablar'), IDLE_MS);
	c.timer.unref();
}

function open(id: string): Conv {
	const have = convs.get(id);
	if (have?.session.alive) return have;
	if (have) finish(have, 'Claude se había cerrado');
	// Las más viejas fuera (no deberían quedar muchas: caducan solas)
	while (convs.size >= MAX_SESSIONS) {
		const oldest = [...convs.values()].sort((a, b) => a.last - b.last)[0];
		finish(oldest, 'demasiadas abiertas');
	}
	const c: Conv = {
		id,
		session: new ClaudeSession(systemPrompt('altavoz')),
		started: Date.now(),
		last: Date.now(),
		transcript: [],
		busy: false,
		contextSent: false,
		timer: null,
		usage: {},
		cut: []
	};
	c.session.on('exit', () => {
		if (convs.get(id) === c && !c.busy) finish(c, 'Claude se ha cerrado');
	});
	c.session.on('error', (e) => console.warn('[altavoz] Claude:', e.message));
	convs.set(id, c);
	touch(c);
	return c;
}

/** Atiende una frase: la manda a Claude y va devolviendo la respuesta según la escribe. */
export async function handleAssist(input: { text?: unknown; conversation_id?: unknown; device?: unknown }, res: ServerResponse) {
	const text = typeof input.text === 'string' ? input.text.trim().slice(0, 2000) : '';
	const id = typeof input.conversation_id === 'string' && input.conversation_id ? input.conversation_id.slice(0, 100) : `x${Date.now()}`;
	const device = typeof input.device === 'string' ? input.device.slice(0, 80) : '';
	res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
	const send = (m: Record<string, unknown>) => !res.writableEnded && res.write(JSON.stringify(m) + '\n');
	if (!text) {
		send({ error: 'No he oído nada.' });
		return res.end();
	}

	const c = open(id);
	if (c.busy) {
		send({ error: 'Espera, que sigo con lo anterior.' });
		return res.end();
	}
	c.busy = true;
	touch(c);

	// La primera frase lleva la foto del día y la memoria (sin pasar de 3 s)
	let prompt = text;
	if (!c.contextSent) {
		c.contextSent = true;
		const ctx = await callDash('get_context', {}, 3000).catch((e) => {
			console.warn('[altavoz] sin contexto del dashboard:', e instanceof Error ? e.message : e);
			return '';
		});
		const where = device ? ` Te habla desde el altavoz «${device}».` : '';
		prompt =
			`[Son las ${hm(new Date())}.${where}${ctx ? `\n<contexto>\nAsí está todo ahora mismo (no lo recites; úsalo cuando venga a cuento):\n${ctx}\n</contexto>` : ''}]\n\n` +
			text;
	}
	c.transcript.push(`${config.userName}: ${text}`);

	let full = '';
	let sent = 0;
	let cut = false; // ha empezado «Fuentes:»: lo que viene ya no se manda
	const flush = (final: boolean) => {
		if (cut) return;
		const m = full.match(SOURCES);
		if (m && m.index !== undefined) {
			cut = true;
			const upto = m.index;
			if (upto > sent) send({ delta: full.slice(sent, upto) });
			sent = upto;
			return;
		}
		const upto = final ? full.length : full.length - HOLD;
		if (upto > sent) {
			const piece = full.slice(sent, upto).replace(/\s*\[COLGAR\]/gi, '');
			if (piece) send({ delta: piece });
			sent = upto;
		}
	};
	const onDelta = (d: string) => {
		full += d;
		flush(false);
	};
	// Al cambiar de párrafo (antes y después de usar una herramienta) se separa con un espacio
	const onTool = () => {
		if (full && !/\s$/.test(full)) full += ' ';
	};

	const result = await new Promise<{ ok: boolean; text: string; error?: string }>((resolve) => {
		const timer = setTimeout(() => {
			c.session.interrupt();
			resolve({ ok: false, text: '', error: 'Se me ha ido el santo al cielo: está tardando demasiado.' });
		}, TURN_MAX_MS);
		const done = (r: { ok: boolean; text: string; error?: string }) => {
			clearTimeout(timer);
			c.session.off('delta', onDelta);
			c.session.off('tool', onTool);
			c.session.off('turnEnd', onEnd);
			c.session.off('exit', onExit);
			resolve(r);
		};
		const onEnd = ({ ok, text }: { ok: boolean; text: string }) => done({ ok, text });
		const onExit = () => done({ ok: false, text: '', error: 'Claude se ha cerrado. Vuelve a probar.' });
		c.session.on('delta', onDelta);
		c.session.on('tool', onTool);
		c.session.on('turnEnd', onEnd);
		c.session.on('exit', onExit);
		// Si el cliente se va (Home Assistant cancela), se corta la respuesta
		res.on('close', () => {
			if (!res.writableFinished) c.session.interrupt();
		});
		try {
			c.session.send(prompt);
		} catch (e) {
			done({ ok: false, text: '', error: e instanceof Error ? e.message : String(e) });
		}
	});

	c.busy = false;
	touch(c);
	flush(true);
	const said = full.split(SOURCES)[0].replace(/\s*\[COLGAR\]/gi, '').trim();
	if (said) c.transcript.push(`Claude: ${said}`);
	if (!result.ok && !said) send({ error: result.error ?? 'No he podido contestar.' });
	else send({ done: true, text: said });
	res.end();
	if (!c.session.alive) finish(c, 'Claude se ha cerrado');
}

/** Al apagar el servicio: guardar lo que haya abierto. */
export function closeAllAssist() {
	for (const c of [...convs.values()]) finish(c, 'el servicio se apaga');
}

export const assistOpen = () => convs.size;
