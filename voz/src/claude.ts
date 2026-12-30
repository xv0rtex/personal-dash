// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Una sesión de Claude Code abierta durante toda la llamada (modo headless con
// entrada y salida stream-json). Así no se paga el arranque en cada frase y
// Claude recuerda lo que se ha hablado.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { config } from './config.js';
import { defaultModel } from './settings.js';

const PASS = ['PATH', 'LANG', 'LC_ALL', 'TZ', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'];
const PASS_PREFIX = ['ANTHROPIC_', 'CLAUDE_CODE_'];

function childEnv(home: string, tmp: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && (PASS.includes(k) || PASS_PREFIX.some((p) => k.startsWith(p)))) env[k] = v;
	}
	if (config.claudeToken) {
		delete env.ANTHROPIC_API_KEY;
		delete env.ANTHROPIC_AUTH_TOKEN;
		env.CLAUDE_CODE_OAUTH_TOKEN = config.claudeToken;
	}
	Object.assign(env, {
		HOME: home,
		CLAUDE_CONFIG_DIR: home,
		TMPDIR: tmp,
		TZ: config.timezone,
		// Sin «pensar» antes de contestar: en voz cada segundo cuenta
		MAX_THINKING_TOKENS: '0',
		// Una herramienta del dashboard colgada no puede dejar la llamada esperando
		MCP_TOOL_TIMEOUT: '15000',
		// Si la API falla, mejor enterarse rápido que reintentar durante un minuto
		CLAUDE_CODE_MAX_RETRIES: '2',
		DISABLE_AUTOUPDATER: '1',
		DISABLE_TELEMETRY: '1',
		DISABLE_ERROR_REPORTING: '1',
		CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
	});
	delete env.CLAUDE_EFFORT;
	return env;
}

export type ClaudeEvents = {
	delta: [text: string];
	tool: [name: string, input: Record<string, unknown>];
	/** Una herramienta ha terminado: cuánto ha tardado y, si falló, por qué */
	toolDone: [name: string, ms: number, error: string | null];
	turnEnd: [info: { ok: boolean; text: string; interrupted: boolean }];
	exit: [code: number | null];
	error: [err: Error];
};

/** costUsd null: una respuesta cortada, sin precio (lo calcula el dashboard) */
export type ModelUsage = { input: number; output: number; cacheRead: number; cacheWrite: number; costUsd: number | null };

export class ClaudeSession extends EventEmitter<ClaudeEvents> {
	private proc: ChildProcessWithoutNullStreams | null = null;
	private buf = '';
	private dir: string;
	private stderr = '';
	busy = false;
	private reqId = 0;
	/** Lo gastado en esta sesión (Claude Code lo da acumulado en cada «result») */
	usage: Record<string, ModelUsage> = {};
	/** Lo de la respuesta en marcha: si se corta aquí (al colgar, al reiniciar), también se ha gastado */
	private live = new Map<string, { model: string; u: Record<string, number>; chars: number }>();
	private liveId = '';
	private toolsRunning = new Map<string, { name: string; t: number }>();
	private controls = new Map<string, (err: string | null) => void>();
	/** El modelo con el que contesta ahora (se puede cambiar en mitad de la llamada) */
	model: string;

	/** tools=false: sin herramientas del dashboard ni internet (llamadas a otras personas) */
	constructor(
		private system: string,
		tools = true,
		model = defaultModel()
	) {
		super();
		this.model = model;
		const home = resolve(config.claudeHome || join(config.dataDir, 'claude'));
		const tmp = join(home, 'tmp');
		mkdirSync(tmp, { recursive: true, mode: 0o700 });
		this.dir = mkdtempSync(join(tmp, 'call-'));
		// La config de MCP lleva el token del dashboard: a un fichero privado, no a la línea de comandos
		const mcpFile = join(this.dir, 'mcp.json');
		writeFileSync(
			mcpFile,
			JSON.stringify({ mcpServers: tools ? { dash: { type: 'http', url: config.mcpUrl, headers: { Authorization: `Bearer ${config.secret}` } } } : {} })
		);
		chmodSync(mcpFile, 0o600);

		const args = [
			'-p',
			'--input-format', 'stream-json',
			'--output-format', 'stream-json',
			'--verbose',
			'--include-partial-messages',
			'--model', model,
			'--system-prompt', system,
			'--mcp-config', mcpFile,
			'--strict-mcp-config',
			// Sin terminal ni ficheros: solo buscar en internet y las herramientas del dashboard. Sin WebFetch:
			// con tus datos delante, un correo o un evento con trampa podría hacerle mandarlos a una web
			'--tools', tools ? 'WebSearch' : '',
			...(tools ? ['--allowedTools', 'mcp__dash', 'WebSearch'] : []),
			'--permission-mode', 'dontAsk',
			'--disable-slash-commands',
			'--setting-sources', '',
			'--no-session-persistence'
		];
		this.proc = spawn(config.claudeBin, args, { cwd: this.dir, env: childEnv(home, tmp), stdio: ['pipe', 'pipe', 'pipe'] });
		this.proc.stdout.setEncoding('utf8').on('data', (d: string) => this.onData(d));
		this.proc.stderr.setEncoding('utf8').on('data', (d: string) => (this.stderr = (this.stderr + d).slice(-4000)));
		this.proc.on('error', (e: NodeJS.ErrnoException) =>
			this.emit('error', new Error(e.code === 'ENOENT' ? `No encuentro Claude Code (${config.claudeBin})` : e.message))
		);
		this.proc.on('close', (code) => {
			if (code && this.stderr) console.error('[claude]', this.stderr.slice(-1500));
			this.proc = null;
			this.cleanup();
			this.emit('exit', code);
		});
		this.proc.stdin.on('error', () => {});
	}

	/** Lo gastado hasta ahora, con la respuesta que se haya quedado a medias */
	takeUsage(): { model: string; u: ModelUsage }[] {
		const out = Object.entries(this.usage).map(([model, u]) => ({ model, u }));
		for (const { model, u, chars } of this.live.values())
			out.push({
				model,
				u: {
					input: u.input_tokens || 0,
					output: Math.max(u.output_tokens || 0, Math.ceil(chars / 4)),
					cacheRead: u.cache_read_input_tokens || 0,
					cacheWrite: u.cache_creation_input_tokens || 0,
					costUsd: null
				}
			});
		this.usage = {};
		this.live.clear();
		return out;
	}

	private track(e: any) {
		if (e?.type === 'message_start' && e.message?.id) {
			this.liveId = String(e.message.id);
			this.live.set(this.liveId, { model: String(e.message.model ?? 'claude'), u: { ...e.message.usage }, chars: 0 });
			return;
		}
		const m = this.live.get(this.liveId);
		if (!m) return;
		if (e?.type === 'content_block_delta') m.chars += String(e.delta?.text ?? e.delta?.thinking ?? e.delta?.partial_json ?? '').length;
		if (e?.type === 'message_delta' && e.usage) {
			for (const [k, v] of Object.entries(e.usage)) if (typeof v === 'number') m.u[k] = v;
			m.chars = 0;
		}
	}

	get alive() {
		return !!this.proc;
	}

	send(text: string) {
		if (!this.proc) throw new Error('La sesión de Claude se ha cerrado');
		this.busy = true;
		this.proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n');
	}

	/** Corta la respuesta en curso (cuando le interrumpes hablando). */
	interrupt() {
		if (!this.proc || !this.busy) return;
		this.proc.stdin.write(
			JSON.stringify({ type: 'control_request', request_id: `int-${++this.reqId}`, request: { subtype: 'interrupt' } }) + '\n'
		);
	}

	/** Cambia de modelo sin cortar: sigue la misma conversación (vale desde la próxima respuesta). */
	setModel(model: string): Promise<void> {
		const p = this.proc;
		if (!p) return Promise.reject(new Error('La sesión de Claude se ha cerrado'));
		const id = `model-${++this.reqId}`;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.controls.delete(id);
				reject(new Error('Claude no ha confirmado el cambio de modelo'));
			}, 4000);
			this.controls.set(id, (err) => {
				clearTimeout(timer);
				if (err) return reject(new Error(err));
				this.model = model;
				resolve();
			});
			p.stdin.write(JSON.stringify({ type: 'control_request', request_id: id, request: { subtype: 'set_model', model } }) + '\n');
		});
	}

	/** Matarla ya (cuando se ha atascado). */
	kill() {
		const p = this.proc;
		if (!p) return;
		p.stdin.destroy();
		p.kill('SIGKILL');
	}

	close() {
		if (!this.proc) return;
		const p = this.proc;
		p.stdin.end();
		setTimeout(() => p.kill('SIGTERM'), 1500).unref();
		setTimeout(() => p.kill('SIGKILL'), 5000).unref();
	}

	private cleanup() {
		rmSync(this.dir, { recursive: true, force: true });
	}

	private onData(d: string) {
		this.buf += d;
		let i: number;
		while ((i = this.buf.indexOf('\n')) >= 0) {
			const line = this.buf.slice(0, i).trim();
			this.buf = this.buf.slice(i + 1);
			if (!line) continue;
			let m: any;
			try {
				m = JSON.parse(line);
			} catch {
				continue;
			}
			this.onMessage(m);
		}
	}

	private onMessage(m: any) {
		if (m.type === 'control_response') {
			const r = m.response ?? {};
			const done = this.controls.get(String(r.request_id));
			if (done) {
				this.controls.delete(String(r.request_id));
				done(r.subtype === 'error' ? String(r.error ?? 'error') : null);
			}
			return;
		}
		if (m.type === 'stream_event') {
			const e = m.event;
			this.track(e);
			if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta' && e.delta.text) this.emit('delta', e.delta.text);
		} else if (m.type === 'assistant') {
			for (const block of m.message?.content ?? []) {
				if (block.type === 'tool_use') {
					if (block.id) this.toolsRunning.set(String(block.id), { name: String(block.name ?? ''), t: Date.now() });
					this.emit('tool', String(block.name ?? ''), (block.input ?? {}) as Record<string, unknown>);
				}
			}
		} else if (m.type === 'user') {
			// Resultados de las herramientas: para saber cuál tarda o falla
			const content = m.message?.content;
			if (!Array.isArray(content)) return;
			for (const block of content) {
				if (block?.type !== 'tool_result') continue;
				const run = this.toolsRunning.get(String(block.tool_use_id));
				if (!run) continue;
				this.toolsRunning.delete(String(block.tool_use_id));
				let err: string | null = null;
				if (block.is_error) {
					const c = block.content;
					err = (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: any) => x?.text ?? '').join(' ') : 'error').trim().slice(0, 160) || 'error';
				}
				this.emit('toolDone', run.name, Date.now() - run.t, err);
			}
		} else if (m.type === 'result') {
			this.busy = false;
			this.toolsRunning.clear();
			// modelUsage es el total de la sesión hasta ahora (no lo de este turno)
			if (m.modelUsage && typeof m.modelUsage === 'object') {
				const next: Record<string, ModelUsage> = {};
				for (const [model, u] of Object.entries(m.modelUsage as Record<string, any>))
					next[model] = {
						input: Number(u.inputTokens) || 0,
						output: Number(u.outputTokens) || 0,
						cacheRead: Number(u.cacheReadInputTokens) || 0,
						cacheWrite: Number(u.cacheCreationInputTokens) || 0,
						costUsd: Number(u.costUSD) || 0
					};
				this.usage = next;
				this.live.clear();
			}
			const interrupted = m.subtype === 'error_during_execution';
			this.emit('turnEnd', { ok: !m.is_error, text: String(m.result ?? ''), interrupted });
			if (m.is_error && !interrupted) {
				const r = String(m.result ?? '');
				this.emit(
					'error',
					new Error(
						/login|auth|401|token/i.test(r)
							? 'Claude Code no tiene sesión: revisa CLAUDE_CODE_OAUTH_TOKEN'
							: /limit|429/i.test(r)
								? 'Has llegado al límite de uso de tu suscripción de Claude'
								: `Claude: ${r.slice(0, 200) || m.subtype}`
					)
				);
			}
		}
	}
}
