// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />
// Service worker: cachea la "carcasa" de la app para que abra al instante y
// enseñe una pantalla decente sin conexión. Los datos (API) nunca se cachean.
import { self } from '$app/service-worker';
import { assets, immutable } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `vida-${version}`;
const PRECACHE = [...immutable.map((f) => f.path), ...assets.map((f) => f.path)];

const OFFLINE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#15161A;color:#F3F2EE;font-family:system-ui;text-align:center;padding:24px">
<div><div style="width:64px;height:64px;border-radius:20px;background:#D4F23C;margin:0 auto 24px"></div>
<h1 style="font-weight:500;margin:0 0 8px">Sin conexión</h1><p style="color:#B9B8B2;margin:0 0 24px">No llego a tu servidor. Revisa la red o el túnel.</p>
<button onclick="location.reload()" style="height:48px;padding:0 20px;border:0;border-radius:14px;background:#D4F23C;color:#15161A;font-size:15px;font-weight:600">Reintentar</button></div>`;

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			.then((c) => c.addAll(PRECACHE))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
			.then(() => self.clients.claim())
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

	if (PRECACHE.includes(url.pathname)) {
		event.respondWith(caches.match(req).then((r) => r ?? fetch(req)));
		return;
	}
	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req).catch(() => new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } }))
		);
	}
});

// ---- Notificaciones (Web Push) ----------------------------------------------------
// El servidor manda {title, body, url, tag}; al tocarla se abre (o se enfoca) esa página.
self.addEventListener('push', (event) => {
	let d: { title?: string; body?: string; url?: string; tag?: string; notice?: number; unread?: number; answer?: boolean; actions?: string[]; ack?: string } = {};
	try {
		d = event.data?.json() ?? {};
	} catch {
		d = { body: event.data?.text() };
	}
	// En la prueba, confirma al servidor que ha llegado hasta aquí
	const received = () =>
		d.ack ? fetch('/api/webpush/received', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ack: d.ack }) }).catch(() => {}) : undefined;
	// El número en el icono de la app (iPhone 16.4+ y escritorio)
	if (typeof d.unread === 'number') navigator.setAppBadge?.(d.unread).catch(() => {});
	event.waitUntil(
		self.registration.showNotification(d.title || 'dash.', {
			body: d.body ?? '',
			icon: '/icon-192.png',
			badge: '/icon-192.png',
			tag: d.tag,
			// Si sustituye a otra del mismo grupo, que suene igual
			...(d.tag ? { renotify: true } : {}),
			// Botones en la propia notificación, donde el sistema los enseñe; si no, salen al tocarla
			...(d.actions?.length ? { actions: d.actions.map((action) => ({ action, title: action === 'hora' ? 'En 1 hora' : 'Hecho' })) } : {}),
			data: { notice: d.notice, answer: d.answer, url: typeof d.url === 'string' && d.url.startsWith('/') ? d.url : '/' }
		}).then(async () => {
			for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage('aviso');
			await received();
		})
	);
});

self.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const data = event.notification.data as { url?: string; notice?: number; answer?: boolean } | undefined;
	const url = new URL(data?.url ?? '/', location.origin).href;
	const post = (body: Record<string, unknown>) =>
		fetch('/api/avisos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: data?.notice, ...body }) });
	const open = () =>
		self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (list) => {
			const win = list.find((c) => c.url.startsWith(location.origin)) as WindowClient | undefined;
			if (win) {
				await win.focus();
				return win.navigate(url);
			}
			return self.clients.openWindow(url);
		});
	if (data?.notice && event.action) {
		// Un botón: se hace sin abrir nada; si falla (sin sesión, sin red), se abre el aviso
		event.waitUntil(
			post(event.action === 'hora' ? { op: 'snooze', when: 'hora' } : { op: 'act', action: event.action })
				.then(async (r) => {
					if (!r.ok) throw new Error();
					const { unread } = (await r.json()) as { unread?: number };
					if (typeof unread === 'number') navigator.setAppBadge?.(unread).catch(() => {});
				})
				.catch(open)
		);
		return;
	}
	// Al tocarla ya la has visto: en la bandeja queda leída (si lleva botones, cuando la contestas)
	if (data?.notice && !data.answer) event.waitUntil(post({ op: 'read' }).catch(() => {}));
	event.waitUntil(open());
});

// Si el navegador cambia la suscripción (caducada o renovada), avisamos al servidor
self.addEventListener('pushsubscriptionchange', ((event: Event & { oldSubscription?: PushSubscription | null; newSubscription?: PushSubscription | null; waitUntil(p: Promise<unknown>): void }) => {
	event.waitUntil(
		(async () => {
			if (event.oldSubscription) await fetch('/api/webpush', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: event.oldSubscription.endpoint }) }).catch(() => {});
			if (event.newSubscription) await fetch('/api/webpush', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ subscription: event.newSubscription.toJSON() }) }).catch(() => {});
		})()
	);
}) as EventListener);
