// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Notificaciones de la propia app (Web Push): en el iPhone llegan si la abres desde el icono de la
// pantalla de inicio (iOS 16.4+). Lo que se manda va cifrado de punta a punta: el servicio de Apple
// (o de Google/Mozilla) solo lo reparte, no puede leerlo.
import { randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { config } from './config';
import { db, getSetting, setSetting } from './db';
import { pushReason } from './notice-rules';
import { decrypt, encrypt, encryptionReady } from './secret';

export type PushSub = { id: number; endpoint: string; label: string; created_at: number; last_ok: number | null };

// Solo servicios de push conocidos: así nadie puede usar el servidor para mandar peticiones a otro sitio
const PUSH_HOSTS = [/\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];
export function allowedEndpoint(url: string): boolean {
	try {
		const u = new URL(url);
		return u.protocol === 'https:' && PUSH_HOSTS.some((r) => r.test(u.hostname));
	} catch {
		return false;
	}
}

/** Claves VAPID: se crean la primera vez; la privada, cifrada en la base de datos */
function vapid(): { publicKey: string; privateKey: string } {
	const pub = getSetting('push.vapidPublic');
	const priv = getSetting('push.vapidPrivate');
	if (pub && priv) return { publicKey: pub, privateKey: decrypt(priv, 'push.vapidPrivate') };
	const k = webpush.generateVAPIDKeys();
	setSetting('push.vapidPublic', k.publicKey);
	setSetting('push.vapidPrivate', encrypt(k.privateKey, 'push.vapidPrivate'));
	return k;
}
/** null si falta ENCRYPTION_KEY (la clave privada no se guarda sin cifrar) */
export const publicKey = () => (encryptionReady() ? vapid().publicKey : null);

export const listSubs = () => db.prepare('SELECT id, endpoint, label, created_at, last_ok FROM push_subs ORDER BY created_at').all() as PushSub[];
export const hasSubs = () => !!db.prepare('SELECT 1 FROM push_subs LIMIT 1').get();

export function addSub(sub: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } }, label: string) {
	const endpoint = String(sub.endpoint ?? '');
	const p256dh = String(sub.keys?.p256dh ?? '');
	const auth = String(sub.keys?.auth ?? '');
	if (!allowedEndpoint(endpoint) || endpoint.length > 1000) throw new Error('Ese servicio de notificaciones no es uno conocido');
	if (!/^[\w-]{20,200}$/.test(p256dh) || !/^[\w-]{8,100}$/.test(auth)) throw new Error('Suscripción no válida');
	db.prepare(
		`INSERT INTO push_subs (endpoint, p256dh, auth, label, created_at) VALUES (?,?,?,?,?)
		 ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label`
	).run(endpoint, p256dh, auth, label.slice(0, 60), Date.now());
}

export const removeSub = (id: number) => db.prepare('DELETE FROM push_subs WHERE id = ?').run(id);
export const removeSubByEndpoint = (endpoint: string) => db.prepare('DELETE FROM push_subs WHERE endpoint = ?').run(endpoint);

/** «iPhone», «Mac · Safari»… a partir del navegador, para reconocer cada dispositivo en Ajustes */
export function deviceLabel(ua: string | null): string {
	const u = ua ?? '';
	const dev = /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android' : /Macintosh/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : /Linux/.test(u) ? 'Linux' : 'Dispositivo';
	const br = /Edg\//.test(u) ? 'Edge' : /Firefox\//.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari\//.test(u) ? 'Safari' : '';
	return br && !['iPhone', 'iPad'].includes(dev) ? `${dev} · ${br}` : dev;
}

export type PushMsg = {
	title: string;
	body: string;
	path?: string;
	tag?: string;
	/** El aviso de la bandeja (al tocarlo queda leído) y cuántos hay sin leer, para el número del icono */
	notice?: number;
	unread?: number;
	/** Lleva botones: al tocarlo se abre con ellos, y no se da por visto hasta que lo contestas */
	answer?: boolean;
	/** Botones en la propia notificación, donde el sistema los enseñe */
	actions?: ('done' | 'habit' | 'hora')[];
	/** Corre prisa: que el móvil lo enseñe ya aunque esté ahorrando batería */
	urgent?: boolean;
	/** Segundos que el servicio lo guarda si el móvil está sin conexión (después ya no llega) */
	ttl?: number;
};
/** ok: dispositivos que lo han recibido · failed: los que han fallado esta vez · gone: los que ya no están apuntados (y se quitan) */
export type PushResult = { ok: number; failed: string[]; gone: string[] };

// La firma se reutiliza unas horas: Apple pide no renovarla más de una vez por hora
let signed: { aud: string; pub: string; auth: string; until: number }[] = [];
function authorization(endpoint: string, keys: { publicKey: string; privateKey: string }): string {
	const aud = new URL(endpoint).origin;
	const now = Date.now();
	signed = signed.filter((s) => s.until > now);
	const hit = signed.find((s) => s.aud === aud && s.pub === keys.publicKey);
	if (hit) return hit.auth;
	// El «subject» que ve el servicio de push: la dirección del dashboard (nunca tu correo)
	const subject = config.origin.startsWith('https://') ? config.origin : 'https://localhost';
	const { Authorization: auth } = webpush.getVapidHeaders(aud, subject, keys.publicKey, keys.privateKey, 'aes128gcm');
	signed.push({ aud, pub: keys.publicKey, auth, until: now + 6 * 3_600_000 });
	return auth;
}

type Row = PushSub & { p256dh: string; auth: string };
type Sent = { ok: true } | { ok: false; gone: boolean; reason: string };

async function sendOne(s: Row, m: PushMsg, ack?: string): Promise<Sent> {
	if (!allowedEndpoint(s.endpoint)) {
		removeSub(s.id);
		return { ok: false, gone: true, reason: 'Ese servicio de notificaciones no es uno conocido' };
	}
	const payload = JSON.stringify({ title: m.title.slice(0, 120), body: m.body.slice(0, 1200), url: m.path ?? '/', tag: m.tag, notice: m.notice, unread: m.unread, answer: m.answer, actions: m.actions, ack });
	try {
		await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
			TTL: Math.max(60, Math.round(m.ttl ?? 12 * 3600)),
			urgency: m.urgent ? 'high' : 'normal',
			timeout: 10_000,
			headers: { Authorization: authorization(s.endpoint, vapid()) }
		});
		db.prepare('UPDATE push_subs SET last_ok = ? WHERE id = ?').run(Date.now(), s.id);
		return { ok: true };
	} catch (e) {
		const { statusCode, body } = e as { statusCode?: number; body?: string };
		const detail = body?.slice(0, 200) || (e instanceof Error ? e.message : String(e));
		console.error('[push]', `${s.label}: ${statusCode ?? ''} ${detail}`);
		// 404/410: ese dispositivo ya no está suscrito (app borrada, permiso quitado…)
		const gone = statusCode === 404 || statusCode === 410;
		if (gone) removeSub(s.id);
		return { ok: false, gone, reason: pushReason(statusCode, detail) };
	}
}

const rows = () => db.prepare('SELECT * FROM push_subs ORDER BY created_at').all() as Row[];

// ---- Prueba con acuse de recibo: que el servicio la acepte no quiere decir que el móvil la enseñe ----
const acks = new Map<string, { at: number; received: boolean }>();
export function ackReceived(ack: string) {
	const a = acks.get(ack);
	if (a) a.received = true;
}
export const ackedOf = (list: string[]) => list.filter((a) => acks.get(a)?.received);

export type TestResult = { id: number; label: string; endpoint: string; ack: string | null; reason: string | null };
export async function testPush(): Promise<TestResult[]> {
	for (const [k, v] of acks) if (v.at < Date.now() - 15 * 60_000) acks.delete(k);
	return Promise.all(
		rows().map(async (s) => {
			const ack = randomBytes(9).toString('base64url');
			acks.set(ack, { at: Date.now(), received: false });
			const r = await sendOne(s, { title: 'Prueba', body: 'Si lees esto, las notificaciones de la app te llegan bien.', path: '/ajustes/avisos', urgent: true, ttl: 600 }, ack);
			return { id: s.id, label: s.label, endpoint: s.endpoint, ack: r.ok ? ack : null, reason: r.ok ? null : r.reason };
		})
	);
}

/** Manda a todos los dispositivos y borra los que ya no existen. */
export async function pushAll(m: PushMsg): Promise<PushResult> {
	const subs = rows();
	if (!subs.length || !encryptionReady()) return { ok: 0, failed: subs.map((s) => s.label), gone: [] };
	const out: PushResult = { ok: 0, failed: [], gone: [] };
	await Promise.all(
		subs.map(async (s) => {
			const r = await sendOne(s, m);
			if (r.ok) out.ok++;
			else (r.gone ? out.gone : out.failed).push(s.label);
		})
	);
	return out;
}
