// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Servidor MCP (Streamable HTTP, respuestas JSON) con las herramientas del dashboard.
// Lo usa el servidor de voz: Claude Code se conecta aquí y usa las mismas acciones
// que el asistente de la web (con registro, confirmación y deshacer).
import { OWNER } from '#lib/server/config.ts';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { getSetting, setSetting } from './db';
import { config, integrations } from './config';
import { activeTools, preview, readTool, withAgent } from './assistant';
import { cerebroContext } from './cerebro';
import { cancelAction, confirmAction, executors, runAction, undoAction, needsHuman, type ActionView } from './actions';
import { loadDashboard } from './dashboard';
import { dashboardContext, deadlinesBlock } from './context';
import { logCall, memoryContext } from './memory';
import { messageCallResult, missedCall } from './calls';
import type { AgentRun } from './agent-runs';

type Rpc = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, any> };
type RpcOut = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const SERVER_INFO = { name: 'vida-dashboard', version: '1.0.0' };

const EXTRA = [
	{
		name: 'get_context',
		description:
			'Resumen actual del dashboard: fecha y hora, agenda de hoy y mañana, próximo traslado, recordatorios, hábitos, tiempo, homelab, proyectos (personales y de la uni), entregas y exámenes de la semana, lo que tienes apuntado en tu memoria y de qué se habló en las últimas llamadas.',
		inputSchema: { type: 'object', properties: {} }
	},
	{
		name: 'confirm_action',
		description: `Ejecuta una acción que quedó PENDIENTE de confirmación (borrados). Úsalo solo después de que ${OWNER} diga que sí en la conversación.`,
		inputSchema: { type: 'object', properties: { action_id: { type: 'string' } }, required: ['action_id'] }
	},
	{
		name: 'cancel_action',
		description: 'Cancela una acción pendiente de confirmación.',
		inputSchema: { type: 'object', properties: { action_id: { type: 'string' } }, required: ['action_id'] }
	},
	{
		name: 'undo_action',
		description: `Deshace una acción ya hecha (por su id de acción), p. ej. si ${OWNER} dice «deshaz eso».`,
		inputSchema: { type: 'object', properties: { action_id: { type: 'string' } }, required: ['action_id'] }
	}
];

const GIFT_TOOLS = new Set(['get_gifts', 'add_gift', 'update_gift', 'add_gift_date']);

/** Quién se conecta: el servidor de voz (todo) o Claude en tu Mac (proyectos y lo que hace falta para planificar) */
export type McpClient = 'voz' | 'mac';

/** Lo que ve Claude en el Mac: sobre todo los proyectos, más agenda, recordatorios y el cerebro para planificar */
const MAC_TOOLS = new Set([
	'get_projects',
	'get_project',
	'add_project',
	'update_project',
	'log_project',
	'add_project_step',
	'update_project_step',
	'check_project_step',
	'add_project_phase',
	'update_project_phase',
	'add_project_reminder',
	'delete_project_reminder',
	'get_deadlines',
	'get_followups',
	'project_followup',
	'get_agenda',
	'list_todos',
	'add_todo',
	'update_todo',
	'complete_todo',
	'get_habits',
	'get_countdowns',
	'cerebro_buscar',
	'cerebro_leer',
	'cerebro_consultar',
	'cerebro_apuntar'
]);

const MAC_INSTRUCTIONS =
	`Dashboard personal de ${OWNER} (sus proyectos, agenda, recordatorios y su cerebro). ` +
	'Para ver qué le falta y proponer planes: get_projects (todos, con su estado y progreso), get_project (uno por dentro: idea, pasos o fases, diario y avisos) y get_deadlines (lo que vence). Antes de proponer un plan, mira su agenda (get_agenda) para que quepa en su semana. ' +
	'Cuando terminéis algo juntos, márcalo tú: check_project_step para el paso hecho y log_project para apuntar el avance en el diario con lo que se ha hecho; si sale trabajo nuevo, add_project_step (en el proyecto por fases, en su fase). No marques nada que no esté hecho de verdad. ' +
	'Lo que merezca recordarse (decisiones, ideas) va a su cerebro con cerebro_apuntar. Las acciones que borran quedan pendientes: pregúntale y, si dice que sí, confirm_action. Todo en español de España.';

const tokenHash = (t: string) => createHash('sha256').update(t).digest();

export function mcpAuthorized(header: string | null): McpClient | null {
	if (!header?.startsWith('Bearer ')) return null;
	const got = tokenHash(header.slice(7));
	if (config.voiceSecret && config.voiceSecret.length >= 24 && timingSafeEqual(got, tokenHash(config.voiceSecret))) return 'voz';
	// El de Claude en el Mac: se genera en Ajustes › Tu Mac y solo se guarda su huella
	const mac = getSetting('mcp.macToken', '');
	if (mac && mac.length === 64 && timingSafeEqual(got, Buffer.from(mac, 'hex'))) return 'mac';
	return null;
}

/** Un token nuevo para Claude en el Mac (el anterior deja de valer). Se enseña una vez. */
export function newMacToken(): string {
	const t = `dash_${randomBytes(32).toString('base64url')}`;
	setSetting('mcp.macToken', tokenHash(t).toString('hex'));
	setSetting('mcp.macTokenAt', String(Date.now()));
	return t;
}
export function revokeMacToken() {
	setSetting('mcp.macToken', '');
	setSetting('mcp.macTokenAt', '');
}
export const macTokenInfo = () => ({ active: getSetting('mcp.macToken', '').length === 64, since: Number(getSetting('mcp.macTokenAt', '')) || null, lastUsed: Number(getSetting('mcp.macLastUsed', '')) || null });

function toolList(client: McpClient) {
	const tools = activeTools().map((t) => ({ name: t.name, description: t.description ?? '', inputSchema: t.input_schema }));
	// Los regalos no salen por la voz (las llamadas y el altavoz de casa se pueden oír)
	// La voz no puede confirmar nada (C3): sin confirm_action en su lista
	if (client === 'voz') return [...tools.filter((t) => !GIFT_TOOLS.has(t.name)), ...EXTRA.filter((t) => t.name !== 'confirm_action')];
	return [
		...tools.filter((t) => MAC_TOOLS.has(t.name)),
		{ ...EXTRA[0], description: 'Resumen actual del dashboard: fecha y hora, agenda, recordatorios, hábitos, proyectos en marcha y entregas de la semana, y lo que dice su cerebro de en qué está ahora.' },
		...EXTRA.slice(1)
	];
}

/** Pide por Telegram, con botones, que confirmes algo que solo puedes confirmar tú */
async function askHumanOnTelegram(v: ActionView, client: McpClient): Promise<boolean> {
	if (!integrations.telegram()) return false;
	const tg = await import('./integrations/telegram');
	const who = client === 'mac' ? 'Claude en tu Mac' : 'TARS en una llamada';
	const html =
		`<b>${needsHuman(v.tool) ? '¿Lo lanzo en el taller?' : '¿Lo hago?'}</b>\n${tg.escapeHtml(v.summary)}` +
		(v.detail ? `\n<i>${tg.escapeHtml(v.detail)}</i>` : '') +
		`\n\nLo ha pedido ${who}. Si no has sido tú, cancélalo.`;
	await tg.sendMessage(html, [[{ text: 'Confirmar', data: `ca:${v.id}` }, { text: 'Cancelar', data: `cc:${v.id}` }]]);
	return true;
}

const text = (t: string, isError = false) => ({ content: [{ type: 'text', text: t.slice(0, 20000) }], isError });

async function callTool(name: string, args: Record<string, any>, client: McpClient) {
	try {
		if (client === 'voz' && GIFT_TOOLS.has(name)) return text('Los regalos no se consultan por voz.', true);
		// Claude en el Mac solo llega a lo suyo (aunque se invente el nombre de otra herramienta)
		if (client === 'mac' && name !== 'get_context' && !['confirm_action', 'cancel_action', 'undo_action'].includes(name) && !MAC_TOOLS.has(name))
			return text(`Esa herramienta no está disponible desde el Mac: ${name}`, true);
		// La voz: solo ahora.md del cerebro (la latencia manda); lo demás, con cerebro_buscar y cerebro_leer
		if (name === 'get_context')
			return text([dashboardContext(await loadDashboard()), await deadlinesBlock(), cerebroContext(client === 'mac' ? 'full' : 'voice'), memoryContext({ aloud: client === 'voz' })].filter(Boolean).join('\n\n'));
		// Interna (la usa el servidor de voz al colgar; no aparece en la lista para Claude)
		if (name === 'log_call') {
			logCall({
				via: String(args.via ?? 'web'),
				startedAt: Number(args.started_at) || Date.now(),
				endedAt: Number(args.ended_at) || Date.now(),
				transcript: String(args.transcript ?? '')
			});
			return text('Guardada.');
		}
		// Interna: ajustes de las llamadas que se cambian desde la web (el modelo con el que empiezan)
		if (name === 'voice_settings') {
			const { voiceModel, voicePerHour, voiceRecordDays } = await import('./calls');
			return text(JSON.stringify({ model: voiceModel(), record_days: voiceRecordDays(), per_hour: voicePerHour() }));
		}
		// Interna: no has cogido una llamada de Claude
		if (name === 'call_missed') {
			await missedCall(String(args.reason ?? ''), String(args.why ?? 'no lo has cogido'), String(args.kind ?? 'manual'));
			return text('Avisado.');
		}
		// Interna: alguien ha fallado el PIN del teléfono (te avisa por Telegram)
		if (name === 'pin_failed' && client === 'voz') {
			const { criticalChannels, send } = await import('./notify');
			const n = Number(args.count) || 1;
			await send(
				{
					kind: 'seguridad',
					group: 'pin',
					title: args.locked ? 'PIN del teléfono bloqueado' : 'PIN del teléfono incorrecto',
					body: `Desde ${String(args.from ?? 'un número oculto').slice(0, 40)}: ${n} ${n === 1 ? 'fallo' : 'fallos'} en la última hora.${args.locked ? ' El PIN queda bloqueado una hora.' : ''} Si no eras tú, alguien está probando.`,
					path: '/ajustes/llamadas',
					important: true
				},
				criticalChannels()
			).catch(() => {});
			return text('Avisado.');
		}
		// Interna: lo gastado en una llamada o recado (Claude, voz, Twilio)
		if (name === 'log_usage') {
			const { recordUsage } = await import('./usage');
			// voz lo reintenta si no le llega la respuesta: cada apunte, una sola vez
			if (args.key) {
				const { once } = await import('./notify');
				if (!once(`consumo:${String(args.key).slice(0, 80)}`)) return text('Ya estaba apuntado.');
			}
			recordUsage(String(args.source ?? 'otros'), Array.isArray(args.events) ? args.events : [], args.ref ? String(args.ref) : null);
			return text('Apuntado.');
		}
		// Interna: cómo ha ido una llamada en tu nombre
		if (name === 'agent_call_result') {
			const { agentCallResult } = await import('./agentcalls');
			await agentCallResult(String(args.id ?? ''), String(args.status ?? ''), String(args.why ?? ''), String(args.transcript ?? ''));
			return text('Recibido.');
		}
		// Interna: cómo ha ido un recado a otro número
		if (name === 'message_call_result') {
			await messageCallResult(String(args.to ?? ''), String(args.text ?? ''), String(args.result ?? ''), args.delivered === true);
			return text('Anotado.');
		}
		if (name === 'confirm_action') {
			// Desde una llamada no se confirma nada de palabra: el número que llama se puede falsificar
			// (auditoría C3). Lo pendiente se confirma con el botón de Telegram o en el dashboard.
			if (client === 'voz')
				return text(`Desde una llamada no se confirma nada: ${OWNER} lo confirma con el botón que le he mandado por Telegram (o en el dashboard). Díselo así.`, true);
			// El Mac confirma lo destructivo normal tras preguntarte; lo del taller, nunca (solo tú)
			const v = await confirmAction(String(args.action_id ?? ''), 'modelo');
			return text(`Hecho: ${v.summary}${v.detail ? ` (${v.detail})` : ''}. Id de acción ${v.id}.`);
		}
		if (name === 'cancel_action') {
			cancelAction(String(args.action_id ?? ''));
			return text('Cancelado.');
		}
		if (name === 'undo_action') {
			const v = await undoAction(String(args.action_id ?? ''));
			return text(`Deshecho: ${v.summary}.`);
		}
		const read = await readTool(name, args);
		if (read !== null) return text(read);
		if (name in executors) {
			const r = await runAction(name, withAgent(name, args, client === 'mac' ? 'mac' : 'llamada'), preview(name, args));
			const v = r.view;
			if (v.status === 'failed') return text(r.forModel, true);
			// Lo acordado en la llamada, por escrito y con dónde deshacerlo
			if (name === 'save_plan' && client === 'voz' && v.undoable) {
				const { send } = await import('./notify');
				void send({ kind: 'llamada', title: 'Próximos días organizados', body: (v.detail ?? '').replaceAll(' · ', '\n'), path: '/calendario' }).catch(() => {});
			}
			// Lo que solo confirmas tú (el taller, y todo lo pendiente si viene de una llamada): botón por Telegram
			if (v.status === 'pending' && (needsHuman(name) || client === 'voz')) {
				const sent = await askHumanOnTelegram(v, client).catch(() => false);
				return text(
					`PENDIENTE, no está hecho: esto lo tiene que confirmar ${OWNER} a mano (${v.summary}). ${sent ? 'Le he mandado un mensaje por Telegram con el botón para confirmarlo.' : 'Que lo confirme en el dashboard.'} No uses confirm_action: no te dejará.`
				);
			}
			// Sin tarjeta: se confirma en la conversación
			if (v.status === 'pending')
				return text(`PENDIENTE, no está hecho: pregúntale a ${OWNER} si confirma (${v.summary}). Si dice que sí, confirm_action con action_id ${v.id}; si no, cancel_action.`);
			return text(`${r.forModel} (id de acción ${v.id}${v.undoable ? ', se puede deshacer' : ''})`);
		}
		return text(`Herramienta desconocida: ${name}`, true);
	} catch (e) {
		return text(`ERROR: ${e instanceof Error ? e.message : e}`, true);
	}
}

async function handle(m: Rpc, client: McpClient): Promise<RpcOut | null> {
	const id = m.id ?? null;
	if (m.id === undefined) return null; // notificación
	switch (m.method) {
		case 'initialize':
			return {
				jsonrpc: '2.0',
				id,
				result: {
					protocolVersion: typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : '2025-06-18',
					capabilities: { tools: { listChanged: false } },
					serverInfo: SERVER_INFO,
					instructions:
						client === 'mac'
							? MAC_INSTRUCTIONS
							: `Herramientas del dashboard personal de ${OWNER}. Lo que borra o tiene efecto fuera (llamar a alguien, el taller…) queda pendiente: lo confirma ${OWNER} con el botón que le llega por Telegram, nunca por voz. Díselo así.`
				}
			};
		case 'ping':
			return { jsonrpc: '2.0', id, result: {} };
		case 'tools/list':
			return { jsonrpc: '2.0', id, result: { tools: toolList(client) } };
		case 'tools/call':
			return { jsonrpc: '2.0', id, result: await callTool(String(m.params?.name ?? ''), (m.params?.arguments ?? {}) as Record<string, any>, client) };
		default:
			return { jsonrpc: '2.0', id, error: { code: -32601, message: `Método no soportado: ${m.method}` } };
	}
}

/** TARS contestando en el chat (agent-runs.ts): solo las herramientas de esa conversación */
async function handleRun(m: Rpc, run: AgentRun): Promise<RpcOut | null> {
	const id = m.id ?? null;
	if (m.id === undefined) return null;
	if (m.method === 'initialize')
		return { jsonrpc: '2.0', id, result: { protocolVersion: typeof m.params?.protocolVersion === 'string' ? m.params.protocolVersion : '2025-06-18', capabilities: { tools: { listChanged: false } }, serverInfo: SERVER_INFO } };
	if (m.method === 'ping') return { jsonrpc: '2.0', id, result: {} };
	if (m.method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: run.tools } };
	if (m.method === 'tools/call') {
		const r = await run.call(String(m.params?.name ?? ''), (m.params?.arguments ?? {}) as Record<string, any>);
		return { jsonrpc: '2.0', id, result: text(r.text, r.isError) };
	}
	return { jsonrpc: '2.0', id, error: { code: -32601, message: `Método no soportado: ${m.method}` } };
}
export async function mcpHandleRun(body: unknown, run: AgentRun): Promise<unknown | null> {
	if (Array.isArray(body)) {
		const out = (await Promise.all(body.map((b) => handleRun(b as Rpc, run)))).filter(Boolean);
		return out.length ? out : null;
	}
	if (!body || typeof body !== 'object' || typeof (body as Rpc).method !== 'string') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Petición no válida' } };
	return handleRun(body as Rpc, run);
}

/** Procesa un mensaje o un lote JSON-RPC. Devuelve null si no hay nada que responder (solo notificaciones). */
export async function mcpHandle(body: unknown, client: McpClient = 'voz'): Promise<unknown | null> {
	if (client === 'mac') setSetting('mcp.macLastUsed', String(Date.now()));
	if (Array.isArray(body)) {
		const out = (await Promise.all(body.map((b) => handle(b as Rpc, client)))).filter(Boolean);
		return out.length ? out : null;
	}
	if (!body || typeof body !== 'object' || typeof (body as Rpc).method !== 'string')
		return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Petición no válida' } };
	return handle(body as Rpc, client);
}
