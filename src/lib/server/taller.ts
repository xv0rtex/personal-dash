// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Taller: le cuentas una idea («móntame una web para…») y una sesión de Claude Code la
// desarrolla sola en su carpeta (contenedor «taller», ver taller/server.mjs). Al acabar
// cada paso te llama o te escribe (lo eliges en cada idea) con lo que ha hecho y te pregunta
// cómo seguir. Cada idea es también un proyecto del dashboard y cada paso queda en su diario.
import { OWNER } from '#lib/server/config.ts';
import type { Progress } from '#lib/steps.ts';
import { feature } from './features';
import { db } from './db';
import { config, integrations } from './config';
import { activeChannels, availableChannels, send } from './notify';
import { addItem, createProject, getProject, updateProject } from './projects';

export type IdeaStatus = 'queued' | 'working' | 'waiting' | 'failed' | 'cancelled';
export type IdeaModel = 'sonnet' | 'opus';
export type IdeaNotify = 'call' | 'telegram';
export const IDEA_MODELS: IdeaModel[] = ['sonnet', 'opus'];
export const IDEA_NOTIFY: IdeaNotify[] = ['call', 'telegram'];

export type IdeaFile = { path: string; size: number; mtime: number };
export type Idea = {
	id: number;
	project_id: number | null;
	title: string;
	model: IdeaModel;
	notify: IdeaNotify;
	status: IdeaStatus;
	session_id: string | null;
	summary: string | null;
	question: string | null;
	files: IdeaFile[];
	main_files: string[];
	error: string | null;
	/** Su carpeta en el taller (y en tu Mac, dentro de Dash/Proyectos) */
	folder: string | null;
	created_at: number;
	updated_at: number;
};
export type IdeaStep = {
	id: number;
	idea_id: number;
	prompt: string;
	model: string;
	status: 'queued' | 'done' | 'failed' | 'cancelled';
	summary: string | null;
	question: string | null;
	changed: string[];
	error: string | null;
	started_at: number;
	ended_at: number | null;
	/** Lo que fue haciendo (pasos y lista de tareas), como en el chat */
	progress: Progress | null;
};

type IdeaRow = Omit<Idea, 'files' | 'main_files'> & { files: string | null; main_files: string | null };
type StepRow = Omit<IdeaStep, 'changed' | 'progress'> & { changed: string | null; progress: string | null };

const parseJson = <T>(s: string | null, def: T): T => {
	try {
		return s ? (JSON.parse(s) as T) : def;
	} catch {
		return def;
	}
};
const toIdea = (r: IdeaRow): Idea => ({ ...r, files: parseJson(r.files, []), main_files: parseJson(r.main_files, []) });
const toStep = (r: StepRow): IdeaStep => ({ ...r, changed: parseJson(r.changed, []), progress: parseJson<Progress | null>(r.progress, null) });

export const tallerEnabled = () => feature('taller') && integrations.taller();

export function getIdea(id: number): Idea | null {
	const r = db.prepare('SELECT * FROM ideas WHERE id = ?').get(id) as IdeaRow | undefined;
	return r ? toIdea(r) : null;
}
export function ideaByProject(projectId: number): Idea | null {
	const r = db.prepare('SELECT * FROM ideas WHERE project_id = ? ORDER BY id DESC LIMIT 1').get(projectId) as IdeaRow | undefined;
	return r ? toIdea(r) : null;
}
export function listIdeas(limit = 20): Idea[] {
	return (db.prepare('SELECT * FROM ideas ORDER BY updated_at DESC LIMIT ?').all(limit) as IdeaRow[]).map(toIdea);
}
export function ideaSteps(id: number): IdeaStep[] {
	return (db.prepare('SELECT * FROM idea_steps WHERE idea_id = ? ORDER BY id').all(id) as StepRow[]).map(toStep);
}

// ---- Hablar con el taller ---------------------------------------------------------------

async function taller(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
	if (!tallerEnabled()) throw new Error('El taller no está configurado (TALLER_URL y TALLER_SECRET en el .env)');
	try {
		return await fetch(`${config.tallerUrl}${path}`, {
			...init,
			headers: { authorization: `Bearer ${config.tallerSecret}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
			signal: AbortSignal.timeout(timeoutMs)
		});
	} catch (e) {
		throw new Error(`No llego al taller (${e instanceof Error ? e.message : e}). ¿Está arrancado el contenedor?`);
	}
}

export async function tallerJson<T>(path: string, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
	const res = await taller(path, init, timeoutMs);
	const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
	if (!res.ok) throw new Error(data?.error ?? `El taller responde ${res.status}`);
	return data as T;
}

export async function tallerHealth(): Promise<{ ok: boolean; busy: { idea_id: number; since: number } | null; queued: number } | null> {
	if (!tallerEnabled()) return null;
	try {
		const res = await fetch(`${config.tallerUrl}/health`, { signal: AbortSignal.timeout(3000) });
		return (await res.json()) as { ok: boolean; busy: { idea_id: number; since: number } | null; queued: number };
	} catch {
		return { ok: false, busy: null, queued: 0 };
	}
}

/** Lo que está haciendo ahora mismo en una idea (null si no está trabajando en ella) */
export async function ideaProgress(id: number): Promise<{ progress: Progress; since: number } | null> {
	try {
		const r = await tallerJson<{ progress: Progress | null; since: number | null }>(`/ideas/${id}/progress`);
		return r.progress && r.since ? { progress: r.progress, since: r.since } : null;
	} catch {
		return null;
	}
}

/** Sube un archivo desde la web a recibidos/ de la idea (lo verá en el siguiente paso). */
export async function uploadIdeaFile(id: number, name: string, data: Uint8Array): Promise<string> {
	const idea = getIdea(id);
	if (!idea) throw new Error('Esa idea no existe');
	const clean = name.replace(/[\\/\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'archivo';
	const path = `recibidos/${clean}`;
	const res = await taller(
		`/ideas/${id}/upload?path=${encodeURIComponent(path)}&title=${encodeURIComponent(idea.title)}`,
		{ method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) },
		180_000
	);
	const r = (await res.json().catch(() => null)) as { path?: string; error?: string } | null;
	if (!res.ok) throw new Error(`No he podido pasarle «${clean}» al taller: ${r?.error ?? res.status}`);
	if (idea.project_id) addItem(idea.project_id, 'log', `📎 Archivo para el taller: ${clean}`);
	await refreshFiles(id).catch(() => {});
	return r?.path ?? path;
}

/** Manda un paso al taller (y lo apunta). Lanza si el taller no lo acepta. */
async function sendStep(idea: Idea, prompt: string, model: IdeaModel): Promise<{ position: number }> {
	const now = Date.now();
	const r = db.prepare('INSERT INTO idea_steps (idea_id, prompt, model, status, started_at) VALUES (?,?,?,?,?)').run(idea.id, prompt, model, 'queued', now);
	const stepId = Number(r.lastInsertRowid);
	try {
		const out = await tallerJson<{ position: number }>('/jobs', {
			method: 'POST',
			body: JSON.stringify({ idea_id: idea.id, step_id: stepId, prompt, model, session_id: idea.session_id, title: idea.title })
		});
		db.prepare("UPDATE ideas SET status = 'working', model = ?, error = NULL, updated_at = ? WHERE id = ?").run(model, now, idea.id);
		return out;
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		db.prepare("UPDATE idea_steps SET status = 'failed', error = ?, ended_at = ? WHERE id = ?").run(msg, Date.now(), stepId);
		// Si ya tenía un paso en marcha, la idea sigue como estaba
		if (!/en marcha/.test(msg)) db.prepare("UPDATE ideas SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(msg, Date.now(), idea.id);
		throw e;
	}
}

const cleanText = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/**
 * Deja en recibidos/ de la idea los archivos que le has mandado por Telegram («tg:12»).
 * Devuelve las rutas donde han quedado.
 */
async function uploadTgFiles(id: number, refs: unknown): Promise<string[]> {
	const { tgFileRefs, readTgFile, markTgFileUsed } = await import('./tgfiles');
	// Los de tu carpeta Dash van como «dash:Notas/plan.md»; el resto, de Telegram
	const all = Array.isArray(refs) ? refs : refs == null || refs === '' ? [] : [refs];
	const isDash = (x: unknown) => /^dash:/i.test(String(x));
	const files = tgFileRefs(all.filter((x) => !isDash(x)));
	const title = getIdea(id)?.title ?? '';
	const out: string[] = [];
	for (const ref of all.filter(isDash).slice(0, 20)) {
		const { readBytes } = await import('./files');
		const { entry, data } = readBytes(String(ref).replace(/^dash:/i, ''), 100 * 1024 * 1024);
		const path = `recibidos/${entry.name}`;
		const res = await taller(
			`/ideas/${id}/upload?path=${encodeURIComponent(path)}&title=${encodeURIComponent(title)}`,
			{ method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(data) },
			120_000
		);
		const r = (await res.json().catch(() => null)) as { path?: string; error?: string } | null;
		if (!res.ok) throw new Error(`No he podido pasarle «${entry.name}» al taller: ${r?.error ?? res.status}`);
		out.push(r?.path ?? path);
	}
	for (const f of files) {
		const path = `recibidos/${f.name}`;
		const res = await taller(
			`/ideas/${id}/upload?path=${encodeURIComponent(path)}&title=${encodeURIComponent(title)}`,
			{ method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: new Uint8Array(readTgFile(f)) },
			120_000
		);
		const data = (await res.json().catch(() => null)) as { path?: string; error?: string } | null;
		if (!res.ok) throw new Error(`No he podido pasarle «${f.name}» al taller: ${data?.error ?? res.status}`);
		markTgFileUsed(f.id, id);
		out.push(data?.path ?? path);
	}
	return out;
}

const filesNote = (paths: string[]) => (paths.length ? `\n\nTe ha mandado ${paths.length === 1 ? 'este archivo' : 'estos archivos'}: ${paths.join(', ')}.` : '');
const shortNames = (paths: string[]) => paths.map((p) => p.replace(/^recibidos\//, '')).join(', ');

/** Pasa archivos de Telegram a una idea sin lanzar ningún paso (los verá en el siguiente). */
export async function addIdeaFiles(id: number, refs: unknown): Promise<{ idea: Idea; paths: string[] }> {
	const idea = getIdea(id);
	if (!idea) throw new Error('Esa idea no existe');
	const paths = await uploadTgFiles(id, refs);
	if (!paths.length) throw new Error('No me has dicho qué archivos');
	if (idea.project_id) addItem(idea.project_id, 'log', `📎 Archivos para el taller: ${shortNames(paths)}`);
	await refreshFiles(id).catch(() => {});
	return { idea: getIdea(id)!, paths };
}

/** Nueva idea: proyecto en el dashboard, carpeta en el taller y primer paso en marcha. */
export async function startIdea(input: { title: unknown; brief: unknown; model?: unknown; notify?: unknown; files?: unknown }): Promise<{ idea: Idea; position: number }> {
	const title = cleanText(input.title, 100);
	const brief = cleanText(input.brief, 8000);
	if (!title || !brief) throw new Error('Falta el nombre de la idea o qué hay que hacer');
	if (!tallerEnabled()) throw new Error('El taller no está configurado (TALLER_URL y TALLER_SECRET en el .env)');
	const model: IdeaModel = input.model === 'opus' ? 'opus' : 'sonnet';
	const notify: IdeaNotify = input.notify === 'call' ? 'call' : 'telegram';
	const now = Date.now();
	const r = db.prepare('INSERT INTO ideas (title, model, notify, status, created_at, updated_at) VALUES (?,?,?,?,?,?)').run(title, model, notify, 'queued', now, now);
	const id = Number(r.lastInsertRowid);
	// Su proyecto, con la idea tal cual la contaste
	try {
		const project = createProject({ title, notes: brief, status: 'progress', tags: ['taller'], source_ref: `taller:${id}` });
		db.prepare('UPDATE ideas SET project_id = ? WHERE id = ?').run(project.id, id);
		addItem(project.id, 'log', `🛠️ Encargado al taller (${model === 'opus' ? 'Opus' : 'Sonnet'}): ${brief.slice(0, 600)}`);
	} catch (e) {
		db.prepare('DELETE FROM ideas WHERE id = ?').run(id);
		throw e;
	}
	let paths: string[] = [];
	try {
		paths = await uploadTgFiles(id, input.files);
	} catch (e) {
		db.prepare("UPDATE ideas SET status = 'failed', error = ? WHERE id = ?").run(e instanceof Error ? e.message : String(e), id);
		throw e;
	}
	const prompt = `Idea: ${title}\n\n${brief}${filesNote(paths)}`;
	const { position } = await sendStep(getIdea(id)!, prompt, model);
	return { idea: getIdea(id)!, position };
}

/** Siguiente paso de una idea (lo que le dices cuando te llama o le escribes). */
export async function continueIdea(id: number, input: { instructions: unknown; model?: unknown; notify?: unknown; files?: unknown }): Promise<{ idea: Idea; position: number }> {
	const idea = getIdea(id);
	if (!idea) throw new Error('Esa idea no existe');
	if (idea.status === 'working' || idea.status === 'queued') throw new Error('Esa idea ya tiene un paso en marcha: espera a que termine o cancélalo');
	const instructions = cleanText(input.instructions, 8000);
	if (!instructions) throw new Error('Falta qué quieres que haga ahora');
	const model: IdeaModel = input.model === 'opus' || input.model === 'sonnet' ? input.model : idea.model;
	if (input.notify === 'call' || input.notify === 'telegram') db.prepare('UPDATE ideas SET notify = ? WHERE id = ?').run(input.notify, id);
	const paths = await uploadTgFiles(id, input.files);
	if (idea.project_id) addItem(idea.project_id, 'log', `➡️ Siguiente paso: ${instructions.slice(0, 600)}${paths.length ? `\n📎 ${shortNames(paths)}` : ''}`);
	const { position } = await sendStep(getIdea(id)!, instructions + filesNote(paths), model);
	return { idea: getIdea(id)!, position };
}

export async function cancelIdea(id: number): Promise<string> {
	const idea = getIdea(id);
	if (!idea) throw new Error('Esa idea no existe');
	if (idea.status !== 'working' && idea.status !== 'queued') return 'No estaba trabajando en ella.';
	const r = await tallerJson<{ cancelled: string | false }>(`/ideas/${id}/cancel`, { method: 'POST', body: '{}' });
	if (!r.cancelled) {
		db.prepare("UPDATE ideas SET status = 'waiting', updated_at = ? WHERE id = ?").run(Date.now(), id);
		return 'No estaba trabajando en ella.';
	}
	return 'Parado.';
}

// ---- Fin de un paso (lo avisa el taller) --------------------------------------------------

export type StepResult = {
	idea_id: number;
	step_id: number;
	folder?: string | null;
	ok: boolean;
	cancelled: boolean;
	session_id: string | null;
	summary: string;
	question: string;
	main_files: string[];
	/** Lo que Claude quiere que te llegue ya por Telegram */
	send_files?: string[];
	files: IdeaFile[];
	changed: string[];
	error: string | null;
	/** Lo que fue haciendo */
	progress?: Progress | null;
	usage: Record<string, { inputTokens?: number; outputTokens?: number; cacheReadInputTokens?: number; cacheCreationInputTokens?: number; costUSD?: number }> | null;
	ms: number;
};

const fmtMin = (ms: number) => (ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

export async function onStepDone(r: StepResult) {
	const idea = getIdea(Number(r.idea_id));
	if (!idea) return;
	const now = Date.now();
	const status: IdeaStatus = r.cancelled ? 'cancelled' : r.ok ? 'waiting' : 'failed';
	const files = Array.isArray(r.files) ? r.files.slice(0, 400) : [];
	const main = (Array.isArray(r.main_files) ? r.main_files : []).filter((p) => files.some((f) => f.path === p)).slice(0, 20);
	db.prepare('UPDATE idea_steps SET status = ?, summary = ?, question = ?, changed = ?, error = ?, ended_at = ?, progress = ? WHERE id = ? AND idea_id = ?').run(
		r.cancelled ? 'cancelled' : r.ok ? 'done' : 'failed',
		cleanText(r.summary, 2000) || null,
		cleanText(r.question, 1000) || null,
		JSON.stringify((r.changed ?? []).slice(0, 100)),
		r.error ? cleanText(r.error, 1000) : null,
		now,
		r.progress && Array.isArray(r.progress.steps) ? JSON.stringify({ steps: r.progress.steps.slice(-400), todos: r.progress.todos ?? null, now: null }).slice(0, 200_000) : null,
		Number(r.step_id),
		idea.id
	);
	db.prepare('UPDATE ideas SET status = ?, session_id = COALESCE(?, session_id), folder = COALESCE(?, folder), summary = ?, question = ?, files = ?, main_files = ?, error = ?, updated_at = ? WHERE id = ?').run(
		status,
		r.session_id && /^[\w-]{8,80}$/.test(r.session_id) ? r.session_id : null,
		typeof r.folder === 'string' && r.folder && r.folder.length <= 120 && !/[\\/]/.test(r.folder) ? r.folder : null,
		r.ok ? cleanText(r.summary, 2000) : idea.summary,
		r.ok ? cleanText(r.question, 1000) : idea.question,
		JSON.stringify(files),
		JSON.stringify(main.length ? main : idea.main_files),
		r.ok || r.cancelled ? null : cleanText(r.error, 1000),
		now,
		idea.id
	);

	// Lo gastado (con la suscripción no se paga aparte, pero se ve en Consumo)
	if (r.usage && typeof r.usage === 'object') {
		try {
			const { claudeEvents, recordUsage } = await import('./usage');
			recordUsage('taller', claudeEvents(r.usage), `taller:${idea.id}:${r.step_id}`);
		} catch (e) {
			console.warn('[taller] consumo:', e instanceof Error ? e.message : e);
		}
	}

	// Al diario del proyecto
	if (idea.project_id && getProject(idea.project_id)) {
		const text = r.cancelled
			? '⏹️ Paso cancelado.'
			: r.ok
				? `🤖 Claude (${fmtMin(r.ms)}): ${cleanText(r.summary, 1500)}${r.question ? `\n❓ ${cleanText(r.question, 600)}` : ''}${r.changed?.length ? `\n📄 ${r.changed.slice(0, 8).join(', ')}${r.changed.length > 8 ? '…' : ''}` : ''}`
				: `⚠️ El paso ha fallado: ${cleanText(r.error, 600)}`;
		try {
			addItem(idea.project_id, 'log', text);
			if (r.ok && r.question) updateProject(idea.project_id, { next_step: cleanText(r.question, 300) });
		} catch (e) {
			console.warn('[taller] diario:', e instanceof Error ? e.message : e);
		}
	}

	if (r.cancelled) return;
	await notifyStep(getIdea(idea.id)!, r).catch((e) => console.error('[taller] aviso:', e));
}

/** El altavoz no lee en voz alta lo que cuenta el taller */
const channels = () => activeChannels().filter((c) => c !== 'speaker');

async function notifyStep(idea: Idea, r: StepResult) {
	const path = idea.project_id ? `/proyectos/${idea.project_id}` : '/proyectos';
	if (!r.ok) {
		if (channels().length)
			await send({ kind: 'taller', group: `taller:${idea.id}`, title: `El taller no ha podido con «${idea.title}»`, body: `${cleanText(r.error, 500)}\n\nDime si lo reintento o cómo seguimos.`, path, timed: true, third: true }, channels());
		return;
	}
	const files = idea.main_files.length ? idea.main_files : (r.changed ?? []).slice(0, 5);
	// Lo que Claude ha decidido mandarte: llega por Telegram aunque el aviso sea una llamada
	const toSend = (Array.isArray(r.send_files) ? r.send_files.map(String) : []).filter((p) => idea.files.some((f) => f.path === p)).slice(0, 5);
	let sent = false;
	if (toSend.length && availableChannels().includes('telegram')) {
		try {
			await sendIdeaFiles(idea.id, { files: toSend });
			sent = true;
		} catch (e) {
			console.warn('[taller] no he podido mandar los archivos:', e instanceof Error ? e.message : e);
		}
	}
	if (idea.notify === 'call') {
		const { callsEnabled, placeCallNow } = await import('./calls');
		if (callsEnabled()) {
			const reason =
				`Has terminado un paso de la idea «${idea.title}» (idea_id=${idea.id}) que ${OWNER} te encargó en el taller. ` +
				`Lo que has hecho: ${cleanText(r.summary, 800)} ` +
				(r.question ? `Lo que le propones ahora: ${cleanText(r.question, 400)} ` : '') +
				(files.length ? `Archivos principales: ${files.join(', ')}. ` : '') +
				(sent ? `Ya le has mandado por Telegram: ${toSend.join(', ')}. ` : '') +
				'Cuéntaselo en dos o tres frases, sin leer rutas, y pregúntale cómo sigue. Si te dice el siguiente paso, usa continue_idea con ese idea_id ' +
				'y pregúntale si al acabar le llamas o le mandas un aviso. Si te pide los archivos, send_idea_files.';
			try {
				await placeCallNow(reason, 'taller');
				return;
			} catch (e) {
				console.warn('[taller] no he podido llamar:', e instanceof Error ? e.message : e);
			}
		}
	}
	if (!channels().length) return;
	await send(
		{
			kind: 'taller',
			group: `taller:${idea.id}`,
			title: `Taller · ${idea.title}`,
			body:
				`${cleanText(r.summary, 1200)}` +
				(r.question ? `\n\n❓ ${cleanText(r.question, 500)}` : '') +
				(files.length ? `\n\n📄 ${files.join(', ')}` : '') +
				(sent ? `\n📎 Te he mandado ${toSend.length === 1 ? 'el archivo' : 'los archivos'} a Telegram.` : '') +
				'\n\nDime el siguiente paso en la página de la idea, en el chat o por Telegram.',
			path,
			timed: true,
			third: true
		},
		channels()
	);
}

// ---- Archivos ------------------------------------------------------------------------------

/** Un archivo de la idea, tal cual lo da el taller (para verlo o descargarlo desde la web). */
export function ideaFile(id: number, path: string): Promise<Response> {
	return taller(`/ideas/${id}/file?path=${encodeURIComponent(path)}`, {}, 60_000);
}
export function ideaZip(id: number): Promise<Response> {
	return taller(`/ideas/${id}/zip`, {}, 120_000);
}
export async function refreshFiles(id: number): Promise<IdeaFile[]> {
	const { files, folder } = await tallerJson<{ files: IdeaFile[]; folder?: string | null }>(`/ideas/${id}/files`);
	db.prepare('UPDATE ideas SET files = ?, folder = COALESCE(?, folder) WHERE id = ?').run(JSON.stringify(files.slice(0, 400)), typeof folder === 'string' && folder.length <= 120 && !/[\\/]/.test(folder) ? folder : null, id);
	return files;
}

const slug = (s: string) =>
	s
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.slice(0, 40) || 'idea';

/**
 * Manda archivos de la idea a tu Telegram. Sin decir cuáles: los principales (o, si son
 * muchos o no hay principales, todo en un .zip). Con all: el .zip.
 */
export async function sendIdeaFiles(id: number, opts: { files?: unknown; all?: unknown } = {}): Promise<string> {
	const idea = getIdea(id);
	if (!idea) throw new Error('Esa idea no existe');
	if (!availableChannels().includes('telegram')) throw new Error('Telegram no está configurado');
	const { sendDocument } = await import('./integrations/telegram');
	const files = await refreshFiles(id);
	if (!files.length) throw new Error('Aún no hay archivos en esa idea');
	const asked = Array.isArray(opts.files) ? opts.files.map(String).filter((p) => files.some((f) => f.path === p)) : [];
	let pick = asked.length ? asked : opts.all ? [] : idea.main_files.filter((p) => files.some((f) => f.path === p));
	if (!pick.length && !opts.all && files.length <= 5) pick = files.map((f) => f.path);
	const caption = `<b>${idea.title.replace(/[<>&]/g, '')}</b>`;
	if (!pick.length || pick.length > 8) {
		const res = await ideaZip(id);
		if (!res.ok) throw new Error('El taller no ha podido comprimir los archivos');
		await sendDocument(await res.blob(), `${slug(idea.title)}.zip`, `${caption} · ${files.length} archivos`);
		return `Te he mandado a Telegram un .zip con los ${files.length} archivos.`;
	}
	for (const p of pick) {
		const res = await ideaFile(id, p);
		if (!res.ok) throw new Error(`No encuentro «${p}»`);
		await sendDocument(await res.blob(), p.split('/').pop() || p, caption);
	}
	return pick.length === 1 ? `Te he mandado «${pick[0]}» a Telegram.` : `Te he mandado ${pick.length} archivos a Telegram: ${pick.join(', ')}.`;
}

// ---- Para Claude ---------------------------------------------------------------------------

const STATUS_LABEL: Record<IdeaStatus, string> = {
	queued: 'en cola',
	working: 'trabajando',
	waiting: 'esperando tu siguiente paso',
	failed: 'falló el último paso',
	cancelled: 'parada'
};

export function ideasForClaude() {
	return listIdeas(15).map((i) => ({
		idea_id: i.id,
		titulo: i.title,
		estado: STATUS_LABEL[i.status],
		modelo: i.model,
		aviso: i.notify === 'call' ? 'llamada' : 'telegram',
		...(i.summary ? { ultimo_resumen: i.summary } : {}),
		...(i.question ? { pregunta_pendiente: i.question } : {}),
		...(i.error && i.status === 'failed' ? { error: i.error } : {}),
		archivos_principales: i.main_files,
		total_archivos: i.files.length,
		...(i.folder && integrations.sync() ? { en_su_mac: `Dash/Proyectos/${i.folder}` } : {}),
		project_id: i.project_id
	}));
}

/** Archivos que te han mandado por Telegram estos días (para pasárselos al taller) */
export async function receivedForClaude() {
	const { recentTgFiles, tgRef, humanSize } = await import('./tgfiles');
	return recentTgFiles(72).map((f) => ({
		file_ref: tgRef(f),
		nombre: f.name,
		tamaño: humanSize(f.size),
		...(f.caption ? { mensaje: f.caption.slice(0, 200) } : {}),
		...(f.idea_id ? { ya_en_idea: f.idea_id } : { sin_usar: true })
	}));
}

/** Línea para el contexto: las ideas que están vivas. */
export function ideasContext(): string {
	if (!tallerEnabled()) return '';
	const live = listIdeas(10).filter((i) => i.status !== 'cancelled' && Date.now() - i.updated_at < 14 * 86400_000);
	const pending = db
		.prepare('SELECT id, name FROM tg_files WHERE idea_id IS NULL AND created_at > ? ORDER BY id DESC LIMIT 5')
		.all(Date.now() - 72 * 3600_000) as { id: number; name: string }[];
	const lines: string[] = [];
	if (live.length)
		lines.push(
			'Ideas en el taller: ' +
				live.map((i) => `«${i.title}» (idea_id=${i.id}, ${STATUS_LABEL[i.status]}${i.question && i.status === 'waiting' ? `; pregunta: ${i.question.slice(0, 120)}` : ''})`).join('; ') +
				'.'
		);
	if (pending.length) lines.push(`Archivos recibidos por Telegram sin pasar al taller: ${pending.map((f) => `«${f.name}» (tg:${f.id})`).join(', ')}.`);
	return lines.join('\n');
}
