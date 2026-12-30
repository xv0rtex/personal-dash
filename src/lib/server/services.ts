// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Servicios desplegados: URLs que se comprueban cada minuto.
// Si una deja de responder (dos comprobaciones seguidas, ~30 s entre ellas) avisa: es crítico, a la app y a Telegram
// y/o te llama, según lo que marcaste en cada una. Cuando vuelve, avisa de que ya funciona.
import { Agent, fetch as undiciFetch } from 'undici';
import { db } from './db';
import { activeChannels, criticalChannels, send } from './notify';

export type ServiceStatus = 'unknown' | 'up' | 'down';

export type Service = {
	id: number;
	name: string;
	url: string;
	notify_telegram: number;
	call_phone: number;
	status: ServiceStatus;
	fails: number;
	last_checked_at: number | null;
	last_change_at: number | null;
	last_ms: number | null;
	last_code: number | null;
	last_error: string | null;
	last_alert_at: number | null;
	alerted: number;
	sort: number;
	created_at: number;
};

export type ServiceView = Omit<Service, 'notify_telegram' | 'call_phone' | 'alerted'> & {
	notify_telegram: boolean;
	call_phone: boolean;
	/** % de comprobaciones buenas en las últimas 24 h (null si aún no hay) */
	uptime24: number | null;
	/** Últimas comprobaciones, de la más antigua a la más reciente (true = bien) */
	recent: (boolean | null)[];
};

const TIMEOUT_MS = 10_000;
const EVERY_MS = 60_000; // ronda normal
const DOWN_AFTER = 2; // fallos seguidos para darlo por caído
const QUIET_MS = 15 * 60_000; // si vuelve a caer en este rato, no se repite el aviso (va y viene)
const KEEP_MS = 8 * 86400_000;
const RECENT = 30;

// ---- Datos ----------------------------------------------------------------------------

const all = () => db.prepare('SELECT * FROM monitored_services ORDER BY sort, id').all() as Service[];
export const getService = (id: number) => db.prepare('SELECT * FROM monitored_services WHERE id = ?').get(id) as Service | undefined;

function cleanUrl(raw: unknown): string {
	let u = String(raw ?? '').trim();
	if (!u) throw new Error('Falta la URL');
	if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) u = `https://${u}`;
	let parsed: URL;
	try {
		parsed = new URL(u);
	} catch {
		throw new Error('Esa URL no es válida');
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Solo URLs http o https');
	if (u.length > 500) throw new Error('URL demasiado larga');
	return parsed.toString();
}

function cleanName(raw: unknown, url: string): string {
	const n = String(raw ?? '').trim().slice(0, 60);
	return n || new URL(url).hostname;
}

export function listServices(): ServiceView[] {
	const since = Date.now() - 86400_000;
	const stats = new Map(
		(
			db.prepare('SELECT service_id, COUNT(*) AS n, SUM(ok) AS good FROM service_checks WHERE at >= ? GROUP BY service_id').all(since) as {
				service_id: number;
				n: number;
				good: number;
			}[]
		).map((r) => [r.service_id, r])
	);
	const lastChecks = db.prepare('SELECT ok FROM service_checks WHERE service_id = ? ORDER BY at DESC LIMIT ?');
	return all().map((s) => {
		const st = stats.get(s.id);
		const recent = (lastChecks.all(s.id, RECENT) as { ok: number }[]).map((r) => r.ok === 1).reverse() as (boolean | null)[];
		while (recent.length < RECENT) recent.unshift(null);
		const { alerted: _a, ...rest } = s;
		return {
			...rest,
			notify_telegram: s.notify_telegram === 1,
			call_phone: s.call_phone === 1,
			uptime24: st && st.n ? Math.round((st.good / st.n) * 1000) / 10 : null,
			recent
		};
	});
}

export function addService(input: { name?: unknown; url?: unknown; notify_telegram?: unknown; call_phone?: unknown }): Service {
	const url = cleanUrl(input.url);
	if (all().some((s) => s.url === url)) throw new Error('Esa URL ya está en la lista');
	const max = (db.prepare('SELECT COALESCE(MAX(sort), 0) AS m FROM monitored_services').get() as { m: number }).m;
	const r = db
		.prepare('INSERT INTO monitored_services (name, url, notify_telegram, call_phone, sort, created_at) VALUES (?, ?, ?, ?, ?, ?)')
		.run(cleanName(input.name, url), url, input.notify_telegram === false ? 0 : 1, input.call_phone ? 1 : 0, max + 1, Date.now());
	return getService(Number(r.lastInsertRowid))!;
}

export function updateService(id: number, input: { name?: unknown; url?: unknown; notify_telegram?: unknown; call_phone?: unknown }): Service {
	const s = getService(id);
	if (!s) throw new Error('Ese servicio no existe');
	const url = input.url !== undefined ? cleanUrl(input.url) : s.url;
	if (url !== s.url && all().some((x) => x.id !== id && x.url === url)) throw new Error('Esa URL ya está en la lista');
	const name = input.name !== undefined ? cleanName(input.name, url) : s.name;
	const tg = input.notify_telegram !== undefined ? (input.notify_telegram ? 1 : 0) : s.notify_telegram;
	const call = input.call_phone !== undefined ? (input.call_phone ? 1 : 0) : s.call_phone;
	db.prepare('UPDATE monitored_services SET name = ?, url = ?, notify_telegram = ?, call_phone = ? WHERE id = ?').run(name, url, tg, call, id);
	// Otra URL es otro servicio: el estado y el historial empiezan de cero
	if (url !== s.url) {
		db.prepare("UPDATE monitored_services SET status = 'unknown', fails = 0, last_checked_at = NULL, last_change_at = NULL, last_ms = NULL, last_code = NULL, last_error = NULL, alerted = 0 WHERE id = ?").run(id);
		db.prepare('DELETE FROM service_checks WHERE service_id = ?').run(id);
	}
	return getService(id)!;
}

export function deleteService(id: number) {
	db.prepare('DELETE FROM monitored_services WHERE id = ?').run(id);
}

// ---- Comprobar ------------------------------------------------------------------------

type Probe = { ok: boolean; code: number | null; ms: number; error: string | null };

const strict = new Agent({ connect: { timeout: TIMEOUT_MS } });
const lax = new Agent({ connect: { timeout: TIMEOUT_MS, rejectUnauthorized: false } });

/** IP privada, localhost o dominio de casa: ahí un certificado autofirmado es lo normal. */
function isPrivateHost(host: string): boolean {
	const h = host.replace(/^\[|\]$/g, '').toLowerCase();
	if (h === 'localhost' || !h.includes('.') || /\.(local|lan|home|internal|localdomain|home\.arpa)$/.test(h)) return true;
	const m = h.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
	if (m) {
		const [a, b] = [Number(m[1]), Number(m[2])];
		return a === 10 || a === 127 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127);
	}
	return h.startsWith('fd') || h === '::1';
}

const CERT_ERR = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|certificate/i;

function why(e: unknown): string {
	const err = e as { name?: string; message?: string; cause?: { code?: string; message?: string } };
	if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return `no responde en ${TIMEOUT_MS / 1000} s`;
	const code = err?.cause?.code ?? '';
	if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'el dominio no resuelve';
	if (code === 'ECONNREFUSED') return 'conexión rechazada';
	if (code === 'ECONNRESET') return 'conexión cortada';
	if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'no se llega a la máquina';
	if (code === 'UND_ERR_CONNECT_TIMEOUT') return `no conecta en ${TIMEOUT_MS / 1000} s`;
	if (CERT_ERR.test(code) || CERT_ERR.test(err?.cause?.message ?? '')) return 'certificado no válido';
	return (err?.cause?.message || err?.message || 'error').slice(0, 120);
}

/** Responde = cualquier cosa menos 404, 5xx o sin respuesta (401/403 cuentan: está vivo, pide login). */
const healthy = (code: number) => code < 400 || code === 401 || code === 403;

export async function probe(url: string): Promise<Probe> {
	const t0 = performance.now();
	const attempt = async (dispatcher: Agent) => {
		const res = await undiciFetch(url, {
			dispatcher,
			redirect: 'follow',
			headers: { 'user-agent': 'personal-dash/servicios', accept: '*/*' },
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		await res.body?.cancel().catch(() => {});
		return res.status;
	};
	try {
		let code: number;
		try {
			code = await attempt(strict);
		} catch (e) {
			// Autofirmado en casa (Proxmox, el router…): se da por bueno
			if (why(e) === 'certificado no válido' && isPrivateHost(new URL(url).hostname)) code = await attempt(lax);
			else throw e;
		}
		const ms = Math.round(performance.now() - t0);
		return { ok: healthy(code), code, ms, error: healthy(code) ? null : `responde ${code}` };
	} catch (e) {
		return { ok: false, code: null, ms: Math.round(performance.now() - t0), error: why(e) };
	}
}

type Change = { s: Service; to: 'down' | 'up'; downFor?: number };

function record(s: Service, p: Probe, now: number): Change | null {
	db.prepare('INSERT INTO service_checks (service_id, at, ok, ms) VALUES (?, ?, ?, ?)').run(s.id, now, p.ok ? 1 : 0, p.ok ? p.ms : null);
	const fails = p.ok ? 0 : s.fails + 1;
	let status: ServiceStatus = s.status;
	if (p.ok) status = 'up';
	// Recién añadido: un fallo basta para enseñarlo caído (de esto no se avisa)
	else if (fails >= DOWN_AFTER || s.status === 'unknown') status = 'down';
	const changed = status !== s.status;
	db.prepare(
		'UPDATE monitored_services SET status = ?, fails = ?, last_checked_at = ?, last_ms = ?, last_code = ?, last_error = ?, last_change_at = ? WHERE id = ?'
	).run(status, fails, now, p.ms, p.code, p.error, changed ? now : s.last_change_at, s.id);
	// Recién añadido y ya caído: se ve en la web, no hace falta despertar a nadie
	if (!changed || s.status === 'unknown') return null;
	return status === 'down' ? { s, to: 'down' } : { s, to: 'up', downFor: s.last_change_at ? now - s.last_change_at : undefined };
}

let lastRound = 0;
let lastPrune = 0;
let running: Promise<void> | null = null;

/**
 * Lo llama el planificador cada 30 s: una ronda por minuto y, entre medias, vuelve a mirar
 * enseguida lo que acaba de fallar para confirmar la caída sin esperar otro minuto.
 */
export async function runServiceChecks(opts: { force?: boolean; id?: number } = {}): Promise<void> {
	// Una a la vez; si la pides a mano mientras corre otra, espera y hace la suya
	while (running) {
		if (!opts.force) return running;
		await running.catch(() => {});
	}
	running = (async () => {
		const now = Date.now();
		const list = all().filter((s) => (opts.id ? s.id === opts.id : true));
		const round = opts.force || now - lastRound >= EVERY_MS - 2000;
		const due = round ? list : list.filter((s) => s.fails > 0 && s.status !== 'down');
		if (!due.length) return;
		if (round && !opts.id) lastRound = now;
		const probes = await Promise.all(due.map((s) => probe(s.url)));
		const changes = due.map((s, i) => record(s, probes[i], Date.now())).filter((c): c is Change => !!c);
		// Caídas que se callaron por ir y venir: si siguen caídas pasado el rato, ahora sí se avisa
		for (const s of all()) {
			if (s.status === 'down' && s.alerted === 2 && Date.now() - (s.last_alert_at ?? 0) > QUIET_MS && !changes.some((c) => c.s.id === s.id))
				changes.push({ s, to: 'down' });
		}
		if (changes.length) await alert(changes).catch((e) => console.error('[servicios] aviso:', e));
		if (now - lastPrune > 3600_000) {
			lastPrune = now;
			db.prepare('DELETE FROM service_checks WHERE at < ?').run(now - KEEP_MS);
		}
	})().finally(() => {
		running = null;
	});
	return running;
}

// ---- Avisos ---------------------------------------------------------------------------

const ago = (ms: number) => {
	const m = Math.round(ms / 60_000);
	return m < 1 ? 'menos de un minuto' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};

async function alert(changes: Change[]) {
	const now = Date.now();
	const down = changes.filter((c) => c.to === 'down' && (!c.s.last_alert_at || now - c.s.last_alert_at > QUIET_MS));
	const flapping = changes.filter((c) => c.to === 'down' && !down.includes(c));
	const back = changes.filter((c) => c.to === 'up' && c.s.alerted === 1);
	const fresh = (id: number) => getService(id)!;

	// alerted: 0 nada · 1 avisado de la caída · 2 caída callada (va y viene), pendiente de avisar si sigue
	for (const c of flapping) {
		if (!c.s.notify_telegram && !c.s.call_phone) continue;
		console.log(`[servicios] ${c.s.name} vuelve a caer (avisé hace poco: si sigue caído en ${QUIET_MS / 60_000} min, aviso)`);
		db.prepare('UPDATE monitored_services SET alerted = 2 WHERE id = ?').run(c.s.id);
	}
	for (const c of changes) if (c.to === 'up' && c.s.alerted === 2) db.prepare('UPDATE monitored_services SET alerted = 0 WHERE id = ?').run(c.s.id);

	// Caídas: un solo mensaje y una sola llamada aunque caigan varios a la vez
	const byTg = down.filter((c) => c.s.notify_telegram);
	const byCall = down.filter((c) => c.s.call_phone);
	for (const c of down) {
		console.log(`[servicios] caído: ${c.s.name} (${fresh(c.s.id).last_error ?? '?'})`);
		if (c.s.notify_telegram || c.s.call_phone) db.prepare('UPDATE monitored_services SET alerted = 1, last_alert_at = ? WHERE id = ?').run(now, c.s.id);
	}

	const line = (s: Service) => {
		const f = fresh(s.id);
		const since = s.alerted === 2 && f.last_change_at ? `, lleva ${ago(now - f.last_change_at)} así` : '';
		return `${s.name}: ${f.last_error ?? 'no responde'}${since} (${s.url})`;
	};
	// La caída y la vuelta de lo mismo van juntas en la bandeja
	const group = (list: { s: Service }[]) => `servicio:${list.map((c) => c.s.id).sort((a, b) => a - b).join(',')}`;
	const channels = criticalChannels();
	if (byTg.length && channels.length) {
		const title = byTg.length === 1 ? `Se ha caído ${byTg[0].s.name}` : `Se han caído ${byTg.length} servicios`;
		await send({ kind: 'servicio', group: group(byTg), title, body: byTg.map((c) => line(c.s)).join('\n'), path: '/casa#servicios', important: true }, channels).catch((e) => console.error('[servicios] aviso:', e));
	}

	if (byCall.length) {
		const names = byCall.map((c) => c.s.name);
		const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} y ${names.at(-1)}`;
		const reason =
			`Aviso urgente: se ${names.length === 1 ? 'ha caído el servicio' : 'han caído los servicios'} ${list}. ` +
			`Detalle: ${byCall.map((c) => line(c.s)).join('; ')}. ` +
			'Díselo en una o dos frases nada más descolgar (qué se ha caído y desde cuándo, ahora mismo) y pregúntale si necesita algo más.';
		const { callsEnabled, placeCallNow } = await import('./calls');
		let failed: string | null = null;
		if (!callsEnabled()) failed = 'las llamadas no están configuradas';
		else await placeCallNow(reason, 'monitor').catch((e) => (failed = e instanceof Error ? e.message : String(e)));
		// Si no se puede llamar, que al menos llegue por escrito (si no iba ya por Telegram)
		const unsent = byCall.filter((c) => !c.s.notify_telegram || !channels.length);
		if (failed && unsent.length && activeChannels().length) {
			await send(
				{ kind: 'servicio', group: group(unsent), title: `No he podido llamarte: se ha caído ${unsent.map((c) => c.s.name).join(', ')}`, body: `${unsent.map((c) => line(c.s)).join('\n')}\n(${failed})`, path: '/casa#servicios', important: true },
				activeChannels()
			).catch((e) => console.error('[servicios] aviso:', e));
		} else if (failed) console.error(`[servicios] no he podido llamar: ${failed}`);
	}

	// Recuperados: solo de los que se avisó
	if (back.length) {
		for (const c of back) {
			console.log(`[servicios] vuelve: ${c.s.name}`);
			db.prepare('UPDATE monitored_services SET alerted = 0 WHERE id = ?').run(c.s.id);
		}
		if (channels.length) {
			const title = back.length === 1 ? `${back[0].s.name} vuelve a funcionar` : `Vuelven a funcionar ${back.length} servicios`;
			const body = back.map((c) => `${c.s.name}: caído ${c.downFor ? ago(c.downFor) : 'un rato'}`).join('\n');
			await send({ kind: 'servicio', group: group(back), title, body, path: '/casa#servicios' }, channels).catch((e) => console.error('[servicios] aviso:', e));
		}
	}
}

// ---- Para Claude -----------------------------------------------------------------------

/** Una línea para el contexto: solo dice algo si hay algo caído. */
export function servicesContext(): string {
	const list = all();
	if (!list.length) return '';
	const down = list.filter((s) => s.status === 'down');
	if (!down.length) return `Servicios desplegados: los ${list.length} responden.`;
	return `Servicios desplegados CAÍDOS: ${down.map((s) => `${s.name} (${s.last_error ?? 'no responde'}, desde hace ${s.last_change_at ? ago(Date.now() - s.last_change_at) : '?'})`).join('; ')}. El resto (${list.length - down.length}) responde.`;
}

/** Para la herramienta get_home. */
export function servicesForClaude() {
	return all().map((s) => ({
		nombre: s.name,
		url: s.url,
		estado: s.status === 'up' ? 'funciona' : s.status === 'down' ? 'caído' : 'sin comprobar',
		...(s.status === 'down' && s.last_error ? { motivo: s.last_error } : {}),
		...(s.last_ms !== null && s.status === 'up' ? { ms: s.last_ms } : {}),
		...(s.last_change_at ? { desde: new Date(s.last_change_at).toISOString() } : {}),
		avisa: [s.notify_telegram ? 'telegram' : '', s.call_phone ? 'llamada' : ''].filter(Boolean).join(' y ') || 'nada'
	}));
}
