// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Sincronización con tu Mac (Syncthing). El contenedor «syncthing» comparte la carpeta Dash:
//   Dash/Proyectos  los proyectos del taller, vinculados: lo que cambie Claude o tú en el Mac
//                   llega al otro lado
//   Dash/Archivos   lo que mandas «Al Mac» desde el dashboard (chat, Telegram, llamadas…)
// El dashboard configura Syncthing por su API (la carpeta, lo que no se sincroniza, emparejar el
// Mac) y enseña cómo va en Ajustes › Tu Mac. Su web no se publica.
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, integrations } from './config';
import { cleanName } from './chatfiles';

export const FOLDER_ID = 'dash';
/** Dónde está la carpeta dentro del contenedor de Syncthing */
const folderPath = () => process.env.SYNCTHING_FOLDER_PATH || '/var/syncthing/Dash';

// Lo que no se sincroniza: dependencias, cachés y git (se rehacen en cada lado y pesan mucho)
const IGNORES = [
	'// Lo pone el dashboard. Puedes añadir lo tuyo debajo.',
	'(?d).DS_Store',
	'(?d)**/.DS_Store',
	'(?d)._*',
	'(?d)**/node_modules',
	'(?d)**/.venv',
	'(?d)**/venv',
	'(?d)**/__pycache__',
	'(?d)**/.cache',
	'(?d)**/.npm',
	'(?d)**/.next',
	'(?d)**/.svelte-kit',
	'(?d)**/.claude',
	'**/.git'
];

export const syncEnabled = () => integrations.sync();

// ---- Cerebro: el vault de Obsidian, como segunda carpeta -----------------------------------
export const CEREBRO_FOLDER_ID = 'cerebro';
const cerebroFolderPath = () => process.env.SYNCTHING_CEREBRO_PATH || '/var/syncthing/Cerebro';
/** Lo mínimo que no se sincroniza en el vault (lo tuyo en el .stignore se respeta) */
const CEREBRO_IGNORES = ['.git', '.cerebro', '.obsidian/workspace.json', '.obsidian/workspace-mobile.json', '.trash', '(?d).DS_Store', '(?d)**/.DS_Store'];
/** ¿Se comparte el cerebro? Con la función encendida y el vault montado */
async function cerebroOn(): Promise<boolean> {
	const [{ feature }, { cerebroReady }] = await Promise.all([import('./features'), import('./cerebro')]);
	return feature('cerebro') && cerebroReady();
}
/** Versiones escalonadas: de lo que se cambia o borra desde el otro lado, una copia por hora el
 * primer día, una por día el primer mes y una por semana hasta un año (en .stversions) */
const STAGGERED = { type: 'staggered', params: { maxAge: String(365 * 86400), cleanInterval: '3600' }, cleanupIntervalS: 3600, fsPath: '', fsType: 'basic' };

async function setupCerebro(devices: { deviceID: string }[]) {
	let folder: Folder | null = null;
	try {
		folder = await st<Folder>(`/rest/config/folders/${CEREBRO_FOLDER_ID}`);
	} catch (e) {
		if ((e as { status?: number }).status !== 404) throw e;
	}
	if (!folder) {
		const defaults = await st<Record<string, unknown>>('/rest/config/defaults/folder');
		await st(`/rest/config/folders/${CEREBRO_FOLDER_ID}`, {
			method: 'PUT',
			body: {
				...defaults,
				id: CEREBRO_FOLDER_ID,
				label: 'Cerebro',
				path: cerebroFolderPath(),
				type: 'sendreceive',
				// Con el Mac que ya tiene la carpeta Dash (lo aceptas en su Syncthing)
				devices,
				ignorePerms: true,
				fsWatcherEnabled: true,
				fsWatcherDelayS: 2,
				versioning: STAGGERED
			}
		});
		console.log('[sync] carpeta Cerebro creada en Syncthing');
	}
	// El .stignore del vault: se añade lo que falte, al final
	const ign = await st<{ ignore: string[] | null }>(`/rest/db/ignores?folder=${CEREBRO_FOLDER_ID}`);
	const cur = ign.ignore ?? [];
	const missing = CEREBRO_IGNORES.filter((l) => !cur.includes(l));
	if (missing.length) {
		const head = cur.length ? [] : ['// Lo pone el dashboard. Pon lo mismo en el .stignore del Mac. Puedes añadir lo tuyo debajo.'];
		await st(`/rest/db/ignores?folder=${CEREBRO_FOLDER_ID}`, { method: 'POST', body: { ignore: [...head, ...cur, ...missing] } });
	}
}

// ---- API de Syncthing ----------------------------------------------------------------
// Con node:http para poder decir Host: localhost (Syncthing rechaza otros nombres de host)
function st<T = unknown>(path: string, opts: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
	const url = new URL(path, config.syncthingUrl);
	const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
	return new Promise((ok, fail) => {
		const req = request(
			{
				hostname: url.hostname,
				port: url.port || 80,
				path: url.pathname + url.search,
				method: opts.method ?? 'GET',
				headers: {
					host: `localhost:${url.port || 80}`,
					'x-api-key': config.syncthingKey,
					...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {})
				},
				timeout: opts.timeoutMs ?? 6000
			},
			(res) => {
				let data = '';
				res.setEncoding('utf8');
				res.on('data', (d) => (data += d));
				res.on('end', () => {
					const code = res.statusCode ?? 0;
					if (code >= 400) return fail(Object.assign(new Error(`Syncthing ${code}: ${data.trim().slice(0, 200)}`), { status: code }));
					try {
						ok((data ? JSON.parse(data) : null) as T);
					} catch {
						ok(data as T);
					}
				});
			}
		);
		req.on('timeout', () => req.destroy(new Error('Syncthing no contesta')));
		req.on('error', (e) => fail(new Error(/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|no contesta/.test(e.message) ? 'No llego a Syncthing. ¿Está arrancado el contenedor «syncthing»?' : e.message)));
		if (body) req.write(body);
		req.end();
	});
}

type Device = { deviceID: string; name: string; addresses: string[]; [k: string]: unknown };
type Folder = { id: string; label: string; path: string; devices: { deviceID: string }[]; [k: string]: unknown };

let myId: string | null = null;
let ready: Promise<void> | null = null;
let readyAt = 0;

/** Deja Syncthing como hace falta: nombre, sin estadísticas, la carpeta Dash y lo que se ignora */
async function setup() {
	const status = await st<{ myID: string }>('/rest/system/status');
	myId = status.myID;
	// Sin la pregunta de las estadísticas de uso; y que se le vea como «Dashboard»
	await st('/rest/config/options', { method: 'PATCH', body: { urAccepted: -1, crashReportingEnabled: false } });
	const me = await st<Device>(`/rest/config/devices/${myId}`);
	if (me.name !== 'Dashboard') await st(`/rest/config/devices/${myId}`, { method: 'PATCH', body: { name: 'Dashboard' } });
	// La web de Syncthing nunca sin contraseña (auditoría A2): sin ella, cualquier contenedor que llegue
	// al 8384 saca un token CSRF de la propia web y puede compartir Dash y Cerebro con otro dispositivo.
	// El dashboard usa la clave de la API, así que la contraseña es aleatoria y no se guarda (Syncthing
	// la guarda con bcrypt). Si algún día quieres entrar en su web, se cambia por la API.
	const gui = await st<{ user?: string; password?: string }>('/rest/config/gui');
	if (!gui.user || !gui.password)
		await st('/rest/config/gui', { method: 'PATCH', body: { user: 'dash', password: randomBytes(24).toString('base64url') } });
	// La carpeta
	let folder: Folder | null = null;
	try {
		folder = await st<Folder>(`/rest/config/folders/${FOLDER_ID}`);
	} catch (e) {
		if ((e as { status?: number }).status !== 404) throw e;
	}
	if (!folder) {
		const defaults = await st<Record<string, unknown>>('/rest/config/defaults/folder');
		await st(`/rest/config/folders/${FOLDER_ID}`, {
			method: 'PUT',
			body: {
				...defaults,
				id: FOLDER_ID,
				label: 'Dash',
				path: folderPath(),
				type: 'sendreceive',
				devices: [{ deviceID: myId }],
				// Cada contenedor escribe con su usuario: que no intente copiar los permisos del Mac
				ignorePerms: true,
				fsWatcherEnabled: true,
				fsWatcherDelayS: 2,
				// Lo que se borra o se sobrescribe desde el otro lado se guarda 14 días en .stversions
				versioning: { type: 'trashcan', params: { cleanoutDays: '14' }, cleanupIntervalS: 3600, fsPath: '', fsType: 'basic' }
			}
		});
		console.log('[sync] carpeta Dash creada en Syncthing');
	}
	// Lo que no se sincroniza (solo si aún no hay nada: si lo cambias tú, se respeta)
	const ign = await st<{ ignore: string[] | null }>(`/rest/db/ignores?folder=${FOLDER_ID}`);
	if (!ign.ignore?.length) await st(`/rest/db/ignores?folder=${FOLDER_ID}`, { method: 'POST', body: { ignore: IGNORES } });
	// El cerebro, si está encendido: compartido con los mismos dispositivos que Dash
	if (await cerebroOn()) {
		const dash = folder ?? (await st<Folder>(`/rest/config/folders/${FOLDER_ID}`));
		await setupCerebro(dash.devices.length ? dash.devices : [{ deviceID: myId }]);
	}
}

/** Que vuelva a mirar la configuración (al encender el cerebro, por ejemplo) */
export function resyncSetup() {
	ready = null;
	if (syncEnabled()) ensureSync().catch((e) => console.error('[sync]', e instanceof Error ? e.message : e));
}

/** Configura Syncthing la primera vez (y reintenta si falló hace más de un minuto) */
export function ensureSync(): Promise<void> {
	if (!syncEnabled()) return Promise.reject(new Error('Falta SYNCTHING_API_KEY en el .env'));
	if (!ready || (readyAt && Date.now() - readyAt > 60_000 && !myId)) {
		readyAt = Date.now();
		ready = setup().catch((e) => {
			myId = null;
			ready = null;
			throw e;
		});
	}
	return ready;
}

// ---- Estado -----------------------------------------------------------------------------

export type SyncDevice = {
	id: string;
	name: string;
	connected: boolean;
	address: string | null;
	lastSeen: string | null;
	/** Lo que tiene ese dispositivo de la carpeta, en % */
	completion: number | null;
	needBytes: number | null;
	shared: boolean;
};
export type SyncStatus =
	| { ok: false; error: string; configured: boolean }
	| {
			ok: true;
			myId: string;
			devices: SyncDevice[];
			pending: { id: string; name: string; address: string; time: string }[];
			folder: { state: string; needFiles: number; errors: number; files: number; bytes: number; conflicts: string[] };
	  };

export async function syncStatus(): Promise<SyncStatus> {
	if (!syncEnabled()) return { ok: false, configured: false, error: 'Falta SYNCTHING_API_KEY en el .env' };
	try {
		await ensureSync();
		const [devices, folder, conns, stats, pending, db] = await Promise.all([
			st<Device[]>('/rest/config/devices'),
			st<Folder>(`/rest/config/folders/${FOLDER_ID}`),
			st<{ connections: Record<string, { connected: boolean; address: string }> }>('/rest/system/connections'),
			st<Record<string, { lastSeen: string }>>('/rest/stats/device'),
			st<Record<string, { name: string; address: string; time: string }>>('/rest/cluster/pending/devices'),
			st<{ state: string; needFiles: number; pullErrors: number; errors: number; localFiles: number; localBytes: number }>(`/rest/db/status?folder=${FOLDER_ID}`)
		]);
		const others = devices.filter((d) => d.deviceID !== myId);
		const out: SyncDevice[] = await Promise.all(
			others.map(async (d) => {
				const shared = folder.devices.some((f) => f.deviceID === d.deviceID);
				const c = conns.connections[d.deviceID];
				let completion: number | null = null;
				let needBytes: number | null = null;
				if (shared) {
					try {
						const comp = await st<{ completion: number; needBytes: number }>(`/rest/db/completion?folder=${FOLDER_ID}&device=${d.deviceID}`);
						completion = Math.round(comp.completion * 10) / 10;
						needBytes = comp.needBytes;
					} catch {
						/* sin datos aún */
					}
				}
				const seen = stats[d.deviceID]?.lastSeen ?? null;
				return {
					id: d.deviceID,
					name: d.name || d.deviceID.slice(0, 7),
					connected: !!c?.connected,
					address: c?.connected ? c.address : null,
					// Syncthing pone 1970 si nunca se ha visto
					lastSeen: seen && !seen.startsWith('1970') ? seen : null,
					completion,
					needBytes,
					shared
				};
			})
		);
		return {
			ok: true,
			myId: myId!,
			devices: out,
			pending: Object.entries(pending ?? {}).map(([id, p]) => ({ id, name: p.name || 'Sin nombre', address: p.address, time: p.time })),
			folder: { state: db.state, needFiles: db.needFiles, errors: (db.pullErrors ?? 0) + (db.errors ?? 0), files: db.localFiles, bytes: db.localBytes, conflicts: findConflicts() }
		};
	} catch (e) {
		return { ok: false, configured: true, error: e instanceof Error ? e.message : String(e) };
	}
}

/** Archivos con conflicto (cambiados en los dos sitios a la vez): Syncthing deja una copia .sync-conflict-… */
function findConflicts(max = 20): string[] {
	const root = config.syncDir;
	const out: string[] = [];
	const skip = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.git', '.stversions', '.cache', '.next', '.svelte-kit', '.npm', '.claude']);
	let seen = 0;
	const walk = (dir: string, rel: string, depth: number) => {
		if (depth > 6 || out.length >= max || seen > 20_000) return;
		let entries: import('node:fs').Dirent[];
		try {
			entries = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			seen++;
			if (e.isDirectory()) {
				if (!skip.has(e.name)) walk(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1);
			} else if (e.name.includes('.sync-conflict-')) out.push(rel ? `${rel}/${e.name}` : e.name);
			if (out.length >= max) return;
		}
	};
	walk(root, '', 0);
	return out;
}

// ---- Emparejar dispositivos -------------------------------------------------------------

const DEVICE_ID = /^[A-Z2-7]{7}(-[A-Z2-7]{7}){7}$/;
export const normalizeDeviceId = (raw: string) => raw.trim().toUpperCase().replace(/\s+/g, '');

/** Añade tu Mac (o acepta el que lo ha pedido) y le comparte la carpeta Dash */
export async function addDevice(rawId: string, name?: string) {
	await ensureSync();
	const id = normalizeDeviceId(rawId);
	if (!DEVICE_ID.test(id)) throw new Error('Ese no parece un ID de Syncthing (8 grupos de 7 letras y números, separados por guiones)');
	if (id === myId) throw new Error('Ese es el ID del propio dashboard, no el de tu Mac');
	const defaults = await st<Record<string, unknown>>('/rest/config/defaults/device');
	let existing: Device | null = null;
	try {
		existing = await st<Device>(`/rest/config/devices/${id}`);
	} catch {
		/* nuevo */
	}
	if (!existing)
		await st(`/rest/config/devices/${id}`, {
			method: 'PUT',
			body: { ...defaults, deviceID: id, name: (name ?? '').trim().slice(0, 60) || 'Mac', addresses: ['dynamic'], autoAcceptFolders: false }
		});
	const folder = await st<Folder>(`/rest/config/folders/${FOLDER_ID}`);
	if (!folder.devices.some((d) => d.deviceID === id))
		await st(`/rest/config/folders/${FOLDER_ID}`, { method: 'PATCH', body: { devices: [...folder.devices, { deviceID: id }] } });
	if (await cerebroOn()) {
		await setupCerebro(folder.devices);
		const cf = await st<Folder>(`/rest/config/folders/${CEREBRO_FOLDER_ID}`);
		if (!cf.devices.some((d) => d.deviceID === id))
			await st(`/rest/config/folders/${CEREBRO_FOLDER_ID}`, { method: 'PATCH', body: { devices: [...cf.devices, { deviceID: id }] } });
	}
	console.log(`[sync] dispositivo vinculado: ${(name ?? 'Mac').slice(0, 30)} (${id.slice(0, 7)})`);
}

export async function removeDevice(rawId: string) {
	await ensureSync();
	const id = normalizeDeviceId(rawId);
	if (id === myId) throw new Error('No puedes quitar el propio dashboard');
	const folder = await st<Folder>(`/rest/config/folders/${FOLDER_ID}`);
	await st(`/rest/config/folders/${FOLDER_ID}`, { method: 'PATCH', body: { devices: folder.devices.filter((d) => d.deviceID !== id) } });
	const cf = await st<Folder>(`/rest/config/folders/${CEREBRO_FOLDER_ID}`).catch(() => null);
	if (cf) await st(`/rest/config/folders/${CEREBRO_FOLDER_ID}`, { method: 'PATCH', body: { devices: cf.devices.filter((d) => d.deviceID !== id) } });
	await st(`/rest/config/devices/${id}`, { method: 'DELETE' }).catch(() => {});
}

/** Rechaza un dispositivo que ha pedido conectarse (no lo vuelve a enseñar hasta que lo pida otra vez) */
export async function dismissPending(rawId: string) {
	await ensureSync();
	await st(`/rest/cluster/pending/devices?device=${normalizeDeviceId(rawId)}`, { method: 'DELETE' });
}

// ---- Mandar archivos «Al Mac» -----------------------------------------------------------

/** Para que no se pise nada: «informe.pdf», «informe (2).pdf»… */
function freeName(dir: string, name: string) {
	const dot = name.lastIndexOf('.');
	const base = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : '';
	let n = name;
	for (let i = 2; existsSync(join(dir, n)); i++) n = `${base} (${i})${ext}`;
	return n;
}

export const ORIGINS = { chat: 'Chat', telegram: 'Telegram', llamadas: 'Llamadas' } as const;
export type Origin = keyof typeof ORIGINS;

/** Lo deja en Dash/Archivos/<origen>/ y devuelve dónde lo verás en el Mac */
export async function sendToMac(origin: Origin, name: string, data: Buffer): Promise<{ path: string }> {
	if (!syncEnabled()) throw new Error('La sincronización con el Mac no está configurada (SYNCTHING_API_KEY)');
	const base = join(config.syncDir, 'Archivos');
	if (!existsSync(base)) throw new Error('No encuentro la carpeta Dash/Archivos: ¿está arrancado el contenedor «syncthing»?');
	const dir = join(base, ORIGINS[origin]);
	if (!existsSync(dir)) {
		mkdirSync(dir, { recursive: true });
		// Syncthing (otro usuario) tiene que poder escribir aquí lo que cambies en el Mac
		chmodSync(dir, 0o777);
	}
	const file = freeName(dir, cleanName(name));
	writeFileSync(join(dir, file), data, { mode: 0o666 });
	chmodSync(join(dir, file), 0o666);
	// Que lo vea ya, sin esperar al vigilante de cambios
	st(`/rest/db/scan?folder=${FOLDER_ID}&sub=${encodeURIComponent(`Archivos/${ORIGINS[origin]}`)}`, { method: 'POST' }).catch(() => {});
	return { path: `Dash/Archivos/${ORIGINS[origin]}/${file}` };
}

/** ¿Hay algún dispositivo vinculado? (para enseñar los botones «Al Mac») */
let pairedCache: { at: number; value: boolean } | null = null;
export async function macPaired(): Promise<boolean> {
	if (!syncEnabled()) return false;
	if (pairedCache && Date.now() - pairedCache.at < 60_000) return pairedCache.value;
	// Se pregunta en cada página: rápido y, si Syncthing no contesta, se recuerda un minuto
	pairedCache = { at: Date.now(), value: false };
	try {
		await Promise.race([ensureSync(), new Promise((_, no) => setTimeout(() => no(new Error('lento')), 2000))]);
		const folder = await st<Folder>(`/rest/config/folders/${FOLDER_ID}`, { timeoutMs: 1500 });
		pairedCache.value = folder.devices.some((d) => d.deviceID !== myId);
	} catch {
		/* sin Syncthing: sin botones */
	}
	return pairedCache.value;
}
export const forgetPairedCache = () => (pairedCache = null);
