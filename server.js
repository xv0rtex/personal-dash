// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Arranca el dashboard (adapter-node) y añade un puente de WebSocket hacia el
// servidor de voz: el navegador abre wss://tu-dominio/voz/call y esto lo pasa
// por dentro a VOICE_URL. Así el servidor de voz no tiene que salir a internet.
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { server } from './build/index.js';

const target = (process.env.VOICE_URL || '').trim().replace(/\/$/, '');

// Una promesa sin capturar no tumba el proceso (con Node 22 lo haría): se perdería lo que vive en
// memoria (trabajos de Claude, el historial de Telegram…). Se apunta en el log y sigue.
process.on('unhandledRejection', (e) => {
	console.error('[proceso] promesa sin capturar:', e instanceof Error ? e.stack || e.message : e);
});

// Al parar (docker stop), salir en cuanto se cierran las conexiones: las tareas periódicas lo dejarían vivo
process.on('sveltekit:shutdown', () => process.exit(0));

// Al servidor de voz solo le pasamos lo que necesita el WebSocket: nada de la cookie de sesión ni
// de otras cabeceras (si el servidor de voz se viera comprometido, no tendría tu sesión). Auditoría B1.
const PASS_HEADERS = ['upgrade', 'connection', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'sec-websocket-protocol', 'origin', 'user-agent'];

server.on('upgrade', (req, socket, head) => {
	const fail = (code, msg) => {
		socket.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
	};
	socket.on('error', () => socket.destroy());
	// Una dirección imposible («//») hace saltar a URL: sin capturarla aquí, tumbaría el proceso entero
	let url;
	try {
		url = new URL(req.url || '/', 'http://x');
	} catch {
		return fail(400, 'Bad Request');
	}
	if (url.pathname !== '/voz/call') return fail(404, 'Not Found');
	if (!target) {
		console.warn('[voz] llamada sin VOICE_URL configurada');
		return fail(503, 'Service Unavailable');
	}

	let t;
	try {
		t = new URL(target);
	} catch {
		return fail(503, 'Service Unavailable');
	}
	const secure = t.protocol === 'https:' || t.protocol === 'wss:';
	const headers = { host: t.host };
	for (const h of PASS_HEADERS) if (req.headers[h] !== undefined) headers[h] = req.headers[h];
	const upstreamReq = (secure ? httpsRequest : httpRequest)({
		hostname: t.hostname,
		port: t.port || (secure ? 443 : 80),
		path: `${t.pathname.replace(/\/$/, '')}/call${url.search}`,
		method: 'GET',
		headers,
		timeout: 10_000
	});

	upstreamReq.on('upgrade', (res, upstream, upstreamHead) => {
		const lines = [`HTTP/1.1 101 ${res.statusMessage || 'Switching Protocols'}`];
		for (let i = 0; i < res.rawHeaders.length; i += 2) lines.push(`${res.rawHeaders[i]}: ${res.rawHeaders[i + 1]}`);
		socket.write(lines.join('\r\n') + '\r\n\r\n');
		if (upstreamHead?.length) socket.write(upstreamHead);
		if (head?.length) upstream.write(head);
		upstream.setNoDelay(true);
		socket.setNoDelay(true);
		upstream.pipe(socket).pipe(upstream);
		const close = () => {
			upstream.destroy();
			socket.destroy();
		};
		upstream.on('error', close);
		upstream.on('close', close);
		socket.on('close', close);
	});
	// El servidor de voz rechazó la conexión (billete caducado, origen…): se lo pasamos tal cual
	upstreamReq.on('response', (res) => {
		res.resume();
		fail(res.statusCode || 502, res.statusMessage || 'Bad Gateway');
	});
	upstreamReq.on('timeout', () => upstreamReq.destroy(new Error('timeout')));
	upstreamReq.on('error', (e) => {
		console.warn(`[voz] no llego al servidor de voz en ${target}: ${e.message}`);
		fail(502, 'Bad Gateway');
	});
	upstreamReq.end();
});
