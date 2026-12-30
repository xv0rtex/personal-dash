// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Dos formas de hablar con Claude:
// - CLI: ejecuta Claude Code en modo no interactivo (`claude -p`) con tu suscripción.
//   Sin terminal ni ficheros: recibe el contexto y devuelve texto o JSON. El chat además usa las
//   herramientas del dashboard por MCP (agent-runs.ts); lo que cambian lo ejecuta esta app.
// - API: SDK de Anthropic con ANTHROPIC_API_KEY (de pago, opcional).
import type { Progress } from '#lib/steps.ts';
import { StreamTracker } from './cli-stream';
import Anthropic from '@anthropic-ai/sdk';
import { spawn } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve, basename, sep } from 'node:path';
import { config, DEMO } from './config';
import { claudeEvents, recordUsage, saveRealLimits, type ModelUsage } from './usage';

let client: Anthropic | null = null;
export function anthropic(): Anthropic {
	if (!config.anthropicKey) throw new Error('Falta ANTHROPIC_API_KEY en el .env');
	client ??= new Anthropic({ apiKey: config.anthropicKey });
	return client;
}

// ---- Claude Code ----------------------------------------------------------

export type CliOptions = {
	system: string;
	prompt: string;
	model?: string;
	/** JSON Schema: si se pasa, la respuesta es un objeto validado con ese esquema. */
	schema?: Record<string, unknown>;
	timeoutMs?: number;
	/**
	 * Internet: true = WebSearch y WebFetch; 'search' = solo WebSearch (no abre URLs: así no puede
	 * mandar datos a una dirección que le hayan colado).
	 */
	web?: boolean | 'search';
	/** Para qué es (Ajustes › Consumo): chat, resumen, memoria… */
	purpose?: string;
	/** Agrupa varias ejecuciones de una misma petición en el consumo */
	ref?: string;
	/** Lo que va haciendo, mientras lo hace (pasos y lista de tareas) */
	onProgress?: (p: Progress) => void;
	/**
	 * Archivos con los que trabaja: se dejan en archivos/ y lo que escriba en salida/ se
	 * devuelve. Puede leer (imágenes y PDF incluidos) y escribir, pero solo dentro de su
	 * carpeta: ni terminal, ni el resto del disco.
	 */
	files?: { name: string; data: Buffer }[];
	/** Archivos que solo puede mirar (en archivos/). Con onStart se le pueden dejar más sobre la marcha. */
	look?: { name: string; data: Buffer }[];
	/** Cuánto piensa antes de contestar (sin nada, lo que decida el modelo: medio) */
	effort?: 'low' | 'medium' | 'high';
	/** Las herramientas del dashboard para esta conversación (agent-runs.ts) */
	mcp?: { url: string; token: string };
	maxTurns?: number;
	/** Si ese modelo está saturado, con cuál contestar */
	fallback?: string;
	/** En qué cola espera: lo que estás esperando tú no hace cola detrás del correo o la memoria */
	lane?: Lane;
	/** Para cortarla desde fuera o dejarle un archivo más en archivos/ */
	onStart?: (kill: () => void, put: (name: string, data: Buffer) => void) => void;
};
/** fondo: resúmenes, correo, memoria… · chat: contestarte · consulta: lo que pide el chat mientras contesta · limpio: el chat sin contexto */
export type Lane = 'fondo' | 'chat' | 'consulta' | 'limpio';

/** No ha llegado a las herramientas del dashboard */
export class NoTools extends Error {}

export type OutFile = { name: string; data: Buffer };
export type CliResult<T> = { text: string; data: T | null; costUsd: number | null; ms: number; files: OutFile[] };

/** Lo que haya dejado en salida/ (solo archivos normales, sin seguir enlaces) */
export function collectOutput(dir: string, max = 10, maxBytes = 20 * 1024 * 1024): OutFile[] {
	const out: OutFile[] = [];
	const walk = (d: string, prefix: string, depth: number) => {
		if (depth > 3 || out.length >= max) return;
		let entries: string[];
		try {
			entries = readdirSync(d).sort();
		} catch {
			return;
		}
		for (const name of entries) {
			if (out.length >= max || name.startsWith('.')) continue;
			const p = join(d, name);
			const st = lstatSync(p);
			if (st.isDirectory()) walk(p, `${prefix}${name} - `, depth + 1);
			else if (st.isFile() && st.size > 0 && st.size <= maxBytes) out.push({ name: `${prefix}${name}`, data: readFileSync(p) });
		}
	};
	walk(dir, '', 0);
	return out;
}

type CliOutput = {
	type?: string;
	subtype?: string;
	is_error?: boolean;
	result?: string;
	structured_output?: unknown;
	total_cost_usd?: number;
	modelUsage?: Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number; costUSD?: number }>;
};

/** Apunta lo gastado en una ejecución (también si ha fallado o se ha cortado: los tokens se han usado). */
function logUsage(used: ModelUsage, opts: CliOptions) {
	if (!used || !Object.keys(used).length) return;
	try {
		recordUsage(opts.purpose ?? 'otros', claudeEvents(used), opts.ref);
	} catch (e) {
		console.warn('[consumo]', e instanceof Error ? e.message : e);
	}
}

/** Carpeta donde Claude Code guarda su configuración (dentro del volumen de datos). */
const claudeHome = () => resolve(process.env.CLAUDE_HOME || join(config.dataDir, 'claude'));

// Variables que se pasan al proceso: solo lo necesario. Así Claude Code no ve
// los tokens de Google, Home Assistant o Proxmox que hay en el .env.
const PASS = ['PATH', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'];
const PASS_PREFIX = ['ANTHROPIC_', 'CLAUDE_CODE_'];

function childEnv(home: string): NodeJS.ProcessEnv {
	const env: NodeJS.ProcessEnv = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v === undefined) continue;
		if (PASS.includes(k) || PASS_PREFIX.some((p) => k.startsWith(p))) env[k] = v;
	}
	// Si hay token de suscripción, que no lo pise una API key que haya en el entorno
	if (config.claudeCodeToken) {
		delete env.ANTHROPIC_API_KEY;
		delete env.ANTHROPIC_AUTH_TOKEN;
		env.CLAUDE_CODE_OAUTH_TOKEN = config.claudeCodeToken;
	}
	env.HOME = home;
	env.CLAUDE_CONFIG_DIR = home;
	// En Docker /tmp es un tmpfs sin permiso de ejecución: usamos una carpeta del volumen
	env.TMPDIR = join(home, 'tmp');
	env.DISABLE_AUTOUPDATER = '1';
	env.DISABLE_TELEMETRY = '1';
	env.DISABLE_ERROR_REPORTING = '1';
	env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
	env.TZ = config.timezone;
	// Las herramientas del dashboard están en esta misma máquina: nunca por el proxy
	env.NO_PROXY = [env.NO_PROXY ?? env.no_proxy, '127.0.0.1', 'localhost'].filter(Boolean).join(',');
	env.no_proxy = env.NO_PROXY;
	// Buscar en internet puede tardar; más de dos minutos y medio, no
	env.MCP_TOOL_TIMEOUT = '150000';
	env.CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS = '0';
	return env;
}

// Una ejecución cada vez en cada cola: evita picos de memoria y que te haga esperar lo que va de fondo.
const queues: Record<Lane, Promise<unknown>> = { fondo: Promise.resolve(), chat: Promise.resolve(), consulta: Promise.resolve(), limpio: Promise.resolve() };

const webTools = (w: CliOptions['web']) => (w === 'search' ? ['WebSearch'] : w ? ['WebSearch', 'WebFetch'] : []);

export function runClaudeCli<T = unknown>(opts: CliOptions): Promise<CliResult<T>> {
	// Modo demo: no hay Claude detrás, solo respuestas de ejemplo
	if (DEMO) return import('./demo/claude').then((m) => m.demoClaude<T>(opts));
	const lane = opts.lane ?? 'fondo';
	const job = queues[lane].then(() => execCli<T>(opts));
	queues[lane] = job.catch(() => undefined);
	return job;
}

function execCli<T>(opts: CliOptions): Promise<CliResult<T>> {
	const home = claudeHome();
	const tmp = join(home, 'tmp');
	mkdirSync(tmp, { recursive: true, mode: 0o700 });
	// Directorio de trabajo vacío (o con los archivos que le pasas): no hay nada más que leer
	const cwd = mkdtempSync(join(tmp, 'run-'));
	const put = (raw: string, data: Buffer) => {
		// Solo el nombre, nunca una ruta: que nada se escriba fuera de archivos/ (auditoría B6)
		const name = basename(String(raw).replace(/\\/g, '/'));
		const dest = join(cwd, 'archivos', name);
		if (!name || name === '.' || name === '..' || !dest.startsWith(join(cwd, 'archivos') + sep)) return;
		writeFileSync(dest, data);
	};
	if (opts.files || opts.look) mkdirSync(join(cwd, 'archivos'));
	if (opts.files) mkdirSync(join(cwd, 'salida'));
	for (const f of [...(opts.files ?? []), ...(opts.look ?? [])]) put(f.name, f.data);

	// La llave de las herramientas, en un archivo privado y fuera de su carpeta: ni en la línea de comandos ni a su alcance
	const mcpFile = `${cwd}.mcp.json`;
	if (opts.mcp) writeFileSync(mcpFile, JSON.stringify({ mcpServers: { dash: { type: 'http', url: opts.mcp.url, headers: { Authorization: `Bearer ${opts.mcp.token}` } } } }), { mode: 0o600 });

	const tracker = new StreamTracker(cwd, opts.onProgress);
	tracker.onLimits = saveRealLimits;
	const args = [
		'-p',
		'--output-format', 'stream-json',
		'--verbose',
		// Para saber lo gastado aunque se corte a medias
		'--include-partial-messages',
		'--model', opts.model || config.claudeCodeModel,
		'--system-prompt', opts.system,
		...(opts.fallback && opts.fallback !== (opts.model || config.claudeCodeModel) ? ['--fallback-model', opts.fallback] : []),
		...(opts.effort ? ['--effort', opts.effort] : []),
		'--tools', [...(opts.files ? ['Read', 'Write', 'Edit'] : opts.look ? ['Read'] : []), ...webTools(opts.web), ...(opts.mcp ? ['ToolSearch'] : [])].join(','),
		...(opts.mcp ? ['--mcp-config', mcpFile] : []),
		'--permission-mode', 'dontAsk',
		'--strict-mcp-config',
		'--disable-slash-commands',
		'--no-session-persistence',
		'--setting-sources', '',
		'--max-turns', String(opts.maxTurns ?? (opts.schema ? 4 : 2) + (opts.web ? 6 : 0) + (opts.files ? 20 : 0))
	];
	// Con archivos: leer solo en su carpeta y escribir solo en salida/ (lo demás se deniega)
	const allowed = [
		...(opts.schema ? ['StructuredOutput'] : []),
		...webTools(opts.web),
		...(opts.mcp ? ['mcp__dash', 'ToolSearch'] : []),
		...(opts.files ? ['Read(./**)', 'Write(./salida/**)', 'Edit(./salida/**)'] : opts.look ? ['Read(./archivos/**)'] : [])
	];
	if (allowed.length) args.push('--allowedTools', ...allowed);
	if (opts.schema) args.push('--json-schema', JSON.stringify(opts.schema));

	const started = Date.now();
	return new Promise((ok, fail) => {
		const child = spawn(config.claudeBin, args, { cwd, env: childEnv(home), stdio: ['pipe', 'pipe', 'pipe'] });
		let out = '';
		let err = '';
		let done = false;
		const finish = (e: Error | null, r?: CliResult<T>) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			if (r && opts.files) r.files = collectOutput(join(cwd, 'salida'));
			rmSync(cwd, { recursive: true, force: true });
			rmSync(mcpFile, { force: true });
			if (e) fail(e);
			else ok(r!);
		};
		const timeout = opts.timeoutMs ?? config.claudeCodeTimeout;
		const timer = setTimeout(() => {
			child.kill('SIGKILL');
			finish(new Error(`Claude Code no respondió en ${Math.round(timeout / 1000)} s`));
		}, timeout);

		opts.onStart?.(() => {
			child.kill('SIGKILL');
			finish(new Error('Cortado'));
		}, put);

		child.stdout.setEncoding('utf8').on('data', (d: string) => {
			tracker.feed(d);
			out = (out + d).slice(-20_000);
			// Sin las herramientas no puede hacer nada: mejor saberlo ya que dejarle inventar
			if (opts.mcp && tracker.mcpFailed && !done) {
				child.kill('SIGKILL');
				finish(new NoTools('Claude Code no ha podido conectar con las herramientas del dashboard'));
			}
		});
		child.stderr.setEncoding('utf8').on('data', (d) => (err = (err + d).slice(-4000)));
		child.on('error', (e: NodeJS.ErrnoException) =>
			finish(
				new Error(
					e.code === 'ENOENT'
						? `No encuentro el ejecutable de Claude Code (${config.claudeBin}). Instálalo con npm i -g @anthropic-ai/claude-code o ajusta CLAUDE_BIN.`
						: `No se pudo ejecutar Claude Code: ${e.message}`
				)
			)
		);
		child.on('close', (code, signal) => {
			tracker.end();
			const parsed = (tracker.result as CliOutput | null) ?? parseOutput(out);
			logUsage(tracker.spent() ?? parsed?.modelUsage, opts);
			if (done) return;
			if (!parsed || parsed.is_error) console.error(`[claude] código ${code}${signal ? ` señal ${signal}` : ''}\n${err.slice(-1500) || out.slice(-1500)}`);
			if (signal === 'SIGKILL' && !parsed) return finish(new Error('Claude Code se ha cerrado de golpe (¿sin memoria en el servidor?)'));
			if (!parsed) {
				return finish(new Error(friendly(err || out) || `Claude Code terminó con código ${code} sin respuesta`));
			}
			if (parsed.is_error || parsed.subtype?.startsWith('error')) {
				if (parsed.subtype === 'error_max_turns') return finish(new Error('Ha llegado al límite de pasos'));
				return finish(new Error(friendly(parsed.result || err) || `Claude Code falló (${parsed.subtype ?? code})`));
			}
			const data = (parsed.structured_output ?? null) as T | null;
			if (opts.schema && data === null) return finish(new Error('Claude Code no devolvió la respuesta en el formato esperado'));
			finish(null, { text: (parsed.result ?? '').trim(), data, costUsd: parsed.total_cost_usd ?? null, ms: Date.now() - started, files: [] });
		});

		child.stdin.on('error', () => {});
		child.stdin.end(opts.prompt);
	});
}

function parseOutput(out: string): CliOutput | null {
	const s = out.trim();
	if (!s) return null;
	try {
		const v = JSON.parse(s);
		if (Array.isArray(v)) return (v.findLast((m: CliOutput) => m?.type === 'result') as CliOutput) ?? null;
		return v as CliOutput;
	} catch {
		// Por si sale algo más antes: la última línea que sea JSON
		for (const line of s.split('\n').reverse()) {
			try {
				const v = JSON.parse(line);
				if (v && typeof v === 'object' && 'result' in v) return v as CliOutput;
			} catch {
				/* siguiente */
			}
		}
		return null;
	}
}

/** Traduce los errores típicos a algo accionable. */
function friendly(raw: string): string {
	const s = raw.trim().slice(0, 400);
	if (!s) return '';
	if (/invalid api key|please run \/login|not logged in|authentication|401|oauth token/i.test(s))
		return 'Claude Code no tiene sesión: genera un token con `claude setup-token` y ponlo en CLAUDE_CODE_OAUTH_TOKEN.';
	if (/usage limit|rate limit|429|limit reached/i.test(s)) return 'Has llegado al límite de uso de tu suscripción de Claude. Prueba más tarde.';
	if (/overloaded|529/i.test(s)) return 'Claude está saturado ahora mismo. Prueba en un momento.';
	return `Claude Code: ${s}`;
}
