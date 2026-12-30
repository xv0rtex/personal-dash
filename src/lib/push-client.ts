// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Notificaciones de la app en este dispositivo: en qué estado están, activarlas y quitarlas.
import { api } from './api';

export type PushState = 'loading' | 'unsupported' | 'ios-browser' | 'denied' | 'off' | 'on';

const b64ToBytes = (b64: string) => {
	const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
	return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

const registration = () =>
	navigator.serviceWorker.getRegistration().then((r) => r ?? navigator.serviceWorker.register('/service-worker.js', { type: import.meta.env.DEV ? 'module' : 'classic' }));

/** ¿Se apuntó con la clave que usa ahora el servidor? Si no, Apple rechaza todo lo que se le mande */
function sameKey(sub: PushSubscription, publicKey: string): boolean {
	const k = sub.options?.applicationServerKey;
	if (!k) return true;
	const a = new Uint8Array(k);
	const b = b64ToBytes(publicKey);
	return a.length === b.length && a.every((x, i) => x === b[i]);
}

const within = <T>(p: Promise<T>, ms: number, msg: string) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);

/** `known`: los dispositivos apuntados en el servidor (si no se pasa, vale con que el navegador esté suscrito) */
export async function pushState(known?: string[], publicKey?: string | null): Promise<{ state: PushState; endpoint: string | null }> {
	try {
		const ios = /iPhone|iPad/.test(navigator.userAgent);
		const standalone = matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
		if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return { state: ios && !standalone ? 'ios-browser' : 'unsupported', endpoint: null };
		if (Notification.permission === 'denied') return { state: 'denied', endpoint: null };
		const reg = await navigator.serviceWorker.getRegistration();
		const sub = await reg?.pushManager.getSubscription();
		return { state: sub && (!known || known.includes(sub.endpoint)) && (!publicKey || sameKey(sub, publicKey)) ? 'on' : 'off', endpoint: sub?.endpoint ?? null };
	} catch {
		return { state: 'unsupported', endpoint: null };
	}
}

/** Pide permiso y apunta este dispositivo. En iOS hay que llamarla justo al tocar el botón. `fresh`: tira la suscripción que hubiera y hace otra. */
export async function subscribePush(publicKey: string, fresh = false): Promise<PushState> {
	const perm = await Notification.requestPermission();
	if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
	const reg = await registration();
	await within(navigator.serviceWorker.ready, 15_000, 'La app no ha terminado de prepararse. Ciérrala del todo, ábrela otra vez desde el icono y repite');
	const old = await reg.pushManager.getSubscription();
	const keep = old && !fresh && sameKey(old, publicKey);
	if (old && !keep) {
		await api('/api/webpush', { method: 'DELETE', body: { endpoint: old.endpoint } }).catch(() => {});
		await old.unsubscribe();
	}
	const sub = (keep ? old : null) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) }));
	await api('/api/webpush', { body: { subscription: sub.toJSON() } });
	return 'on';
}

export async function unsubscribePush() {
	const reg = await navigator.serviceWorker.getRegistration();
	const sub = await reg?.pushManager.getSubscription();
	if (!sub) return;
	await api('/api/webpush', { method: 'DELETE', body: { endpoint: sub.endpoint } });
	await sub.unsubscribe();
}

export type PushTest = { id: number; label: string; endpoint: string; state: 'received' | 'silent' | 'rejected'; reason: string | null };

/** Manda una prueba a todos los dispositivos y espera a que cada uno confirme que le ha llegado */
export async function testDevices(): Promise<PushTest[]> {
	// Con la versión de ahora del service worker (la anterior no sabe confirmar)
	const reg = await navigator.serviceWorker?.getRegistration();
	await within(Promise.resolve(reg?.update()), 5_000, '').catch(() => {});
	for (let i = 0; i < 20 && (reg?.installing || reg?.waiting); i++) await new Promise((r) => setTimeout(r, 300));
	const { devices } = await api<{ devices: { id: number; label: string; endpoint: string; ack: string | null; reason: string | null }[] }>('/api/webpush/test', { body: {} });
	const waiting = new Set(devices.flatMap((d) => (d.ack ? [d.ack] : [])));
	const received = new Set<string>();
	for (let i = 0; i < 12 && received.size < waiting.size; i++) {
		await new Promise((r) => setTimeout(r, 1000));
		const q = [...waiting].map((a) => `ack=${encodeURIComponent(a)}`).join('&');
		for (const a of (await api<{ received: string[] }>(`/api/webpush/test?${q}`)).received) received.add(a);
	}
	return devices.map(({ id, label, endpoint, ack, reason }) => ({ id, label, endpoint, reason, state: !ack ? 'rejected' : received.has(ack) ? 'received' : 'silent' }));
}
