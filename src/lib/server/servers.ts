// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Otros servidores Linux (un VPS, por ejemplo) con el agente (disk-agent) instalado: su
// estado (CPU, memoria, carga, uptime, discos, red y temperaturas) en Casa y en Hoy, y avisos por
// Telegram si se cae, se llena un disco o se calienta. Se añaden en Ajustes › Servidores.
import { randomBytes } from 'node:crypto';
import { getSetting, setSetting } from './db';
import { decrypt, encrypt, encryptionReady } from './secret';
import { config } from './config';
import type { HostSensors } from './integrations/disks';

export type ServerConf = { id: string; name: string; url: string; token: string; insecure?: boolean };
type Stored = { id: string; name: string; url: string; token: string; insecure?: boolean };

export type ServerSystem = {
	host: string;
	os: string | null;
	kernel: string;
	uptime: number;
	cores: number;
	cpu_pct: number | null;
	load: [number, number, number];
	mem: { total: number; used: number; available: number; pct: number };
	swap: { total: number; used: number };
	filesystems: { mount: string; fstype: string; total: number; used: number; free: number; pct: number }[];
	net: { rx_bps: number | null; tx_bps: number | null };
	updates: number | null;
	reboot_required: boolean;
	sensors: HostSensors | null;
	at: number;
};
export type ServerState = { id: string; name: string; url: string; ok: boolean; error: string | null; data: ServerSystem | null; checkedAt: number; downSince: number | null };

const AAD = (id: string) => `server:${id}`;

function stored(): Stored[] {
	try {
		return JSON.parse(getSetting('servers', '[]')) as Stored[];
	} catch {
		return [];
	}
}

function reveal(s: Stored): string {
	if (s.token.startsWith('v1:')) {
		try {
			return decrypt(s.token, AAD(s.id));
		} catch {
			return '';
		}
	}
	return s.token;
}

export const listServers = (): Omit<ServerConf, 'token'>[] => stored().map(({ token: _t, ...r }) => r);
const confs = (): ServerConf[] => stored().map((s) => ({ ...s, token: reveal(s) }));

function normUrl(u: string): string {
	const url = new URL(/^https?:\/\//i.test(u.trim()) ? u.trim() : `http://${u.trim()}`);
	if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('La dirección tiene que ser http(s)://…');
	return url.toString().replace(/\/+$/, '');
}

export function saveServer(input: { id?: string; name?: string; url?: string; token?: string; insecure?: boolean }) {
	const list = stored();
	const cur = input.id ? list.find((s) => s.id === input.id) : undefined;
	if (input.id && !cur) throw new Error('Ese servidor ya no está');
	const id = cur?.id ?? randomBytes(6).toString('hex');
	const name = (input.name ?? cur?.name ?? '').trim().slice(0, 40);
	if (!name) throw new Error('Ponle nombre');
	const url = input.url !== undefined ? normUrl(input.url) : cur!.url;
	let token = cur?.token ?? '';
	if (input.token) {
		if (input.token.trim().length < 24) throw new Error('El token del agente tiene al menos 24 caracteres');
		token = encryptionReady() ? encrypt(input.token.trim(), AAD(id)) : input.token.trim();
	}
	if (!token) throw new Error('Falta el token del agente');
	const next: Stored = { id, name, url, token, insecure: input.insecure ?? cur?.insecure ?? false };
	setSetting('servers', JSON.stringify(cur ? list.map((s) => (s.id === id ? next : s)) : [...list, next]));
	delete cache[id];
	return { id, name, url, insecure: next.insecure };
}

export function deleteServer(id: string) {
	setSetting('servers', JSON.stringify(stored().filter((s) => s.id !== id)));
	delete cache[id];
}

// ---- Leer cada servidor ---------------------------------------------------------------

const g = globalThis as unknown as { __servers?: Record<string, ServerState> };
const cache = (g.__servers ??= {});
const TTL = 20_000;

async function fetchSystem(s: ServerConf): Promise<ServerSystem> {
	const init: RequestInit & { dispatcher?: unknown } = { headers: { authorization: `Bearer ${s.token}` }, signal: AbortSignal.timeout(8000) };
	if (s.insecure && s.url.startsWith('https:')) {
		// Certificado autofirmado (el del propio agente): se acepta solo para este servidor
		const { Agent } = await import('undici');
		init.dispatcher = new Agent({ connect: { rejectUnauthorized: false } });
	}
	const res = await fetch(`${s.url}/system`, init as RequestInit);
	if (!res.ok) {
		const j = (await res.json().catch(() => ({}))) as { error?: string };
		throw new Error(j.error ?? `Responde ${res.status}`);
	}
	return (await res.json()) as ServerSystem;
}

async function probe(s: ServerConf, force: boolean): Promise<ServerState> {
	const prev = cache[s.id];
	if (!force && prev && Date.now() - prev.checkedAt < TTL) return prev;
	let st: ServerState;
	try {
		const data = await fetchSystem(s);
		st = { id: s.id, name: s.name, url: s.url, ok: true, error: null, data, checkedAt: Date.now(), downSince: null };
	} catch (e) {
		const code = (e as { cause?: { code?: string } }).cause?.code;
		const msg =
			e instanceof Error
				? e.name === 'TimeoutError'
					? 'No responde'
					: e.message === 'fetch failed'
						? `No llego${code ? ` (${code})` : ''}`
						: /^Responde 404$|no existe|not found/i.test(e.message)
							? 'El agente es una versión antigua sin /system: actualízalo'
							: e.message
				: String(e);
		st = { id: s.id, name: s.name, url: s.url, ok: false, error: msg, data: prev?.data ?? null, checkedAt: Date.now(), downSince: prev?.downSince ?? (prev?.ok === false ? prev.checkedAt : Date.now()) };
	}
	cache[s.id] = st;
	return st;
}

export async function serverStates(force = false): Promise<ServerState[]> {
	return Promise.all(confs().map((s) => probe(s, force)));
}

/**
 * El Proxmox de casa: se configura en el .env (PROXMOX_* para la API y DISKS_URL/DISKS_TOKEN para su
 * agente), no aquí. Se enseña en Ajustes › Servidores para verlo todo junto; su tarjeta sigue siendo
 * la del homelab y sus avisos (temperaturas) van por su lado.
 */
export async function proxmoxServer(force = false) {
	const api = !!config.pveUrl;
	const agent = !!(config.disksUrl && config.disksToken);
	if (!api && !agent) return null;
	const state = agent ? await probe({ id: 'proxmox', name: 'Proxmox', url: config.disksUrl, token: config.disksToken }, force).catch(() => null) : null;
	return { api, apiUrl: config.pveUrl, agent, agentUrl: config.disksUrl, state };
}

export const serversConfigured = () => stored().length > 0;

/** Probar uno antes de guardarlo */
export async function testServer(input: { id?: string; url: string; token: string; insecure?: boolean }): Promise<ServerSystem> {
	// Editando uno guardado sin volver a escribir el token: el que ya tiene
	const token = input.token.trim() || (input.id ? (confs().find((c) => c.id === input.id)?.token ?? '') : '');
	if (!token) throw new Error('Falta el token del agente');
	return fetchSystem({ id: 'test', name: 'test', url: normUrl(input.url), token, insecure: input.insecure });
}

// ---- Avisos: caído, disco lleno y temperaturas ----------------------------------------

const alerted = (g as unknown as { __srvAlerted?: Record<string, number> }).__srvAlerted ?? {};
(g as unknown as { __srvAlerted?: Record<string, number> }).__srvAlerted = alerted;
const DOWN_MS = 5 * 60_000;
const REPEAT_MS = 6 * 3600_000;

/** Cada minuto desde el planificador */
export async function runServerChecks() {
	if (!serversConfigured()) return;
	const { activeChannels, send } = await import('./notify');
	const ch = activeChannels().filter((c) => c !== 'speaker');
	if (!ch.length) return;
	const states = await serverStates(true);
	const now = Date.now();
	const fire = async (key: string, title: string, body: string, important: boolean) => {
		if (alerted[key] && now - alerted[key] < REPEAT_MS) return;
		alerted[key] = now;
		await send({ kind: 'servidor', group: `servidor:${key}`, title, body, path: '/casa', important }, ch).catch(() => {});
	};
	const clear = async (key: string, title: string, body: string) => {
		if (!alerted[key]) return;
		delete alerted[key];
		await send({ kind: 'servidor', group: `servidor:${key}`, title, body, path: '/casa' }, ch).catch(() => {});
	};
	for (const s of states) {
		// Caído más de 5 minutos
		if (!s.ok && s.downSince && now - s.downSince >= DOWN_MS)
			await fire(`down:${s.id}`, `${s.name} no responde`, `Desde hace ${Math.round((now - s.downSince) / 60_000)} min: ${s.error}.`, true);
		if (s.ok) await clear(`down:${s.id}`, `${s.name} vuelve a responder`, s.data ? `Lleva ${Math.round(s.data.uptime / 60)} min encendido.` : '');
		if (!s.ok || !s.data) continue;
		// Discos casi llenos
		for (const f of s.data.filesystems) {
			const key = `disk:${s.id}:${f.mount}`;
			// Al 95 % ya es crítico: avisa aunque acabe de avisar del 90
			const full = f.pct >= 95;
			if (!full) delete alerted[`${key}:lleno`];
			if (f.pct >= 90) await fire(full ? `${key}:lleno` : key, `${s.name}: ${f.mount} al ${Math.round(f.pct)} %`, `Quedan ${(f.free / 1e9).toFixed(1)} GB libres.`, full);
			else if (f.pct < 85) await clear(key, `${s.name}: ${f.mount} ya tiene sitio`, `Ahora al ${Math.round(f.pct)} %.`);
		}
	}
}
