// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { config, DEMO_PORT } from '#lib/server/config.ts';
import { validateSession } from '#lib/server/auth.ts';
import { startScheduler } from '#lib/server/scheduler.ts';
import { hookErrorLog } from '#lib/server/errlog.ts';
import { uiLang } from '#lib/server/lang.ts';
import { getSetting } from '#lib/server/db.ts';
import { overLimit, verifyToken } from '#lib/server/apitokens.ts';
import { clientIp } from '#lib/server/http.ts';
import { featureOfPath, FEATURES, type FeatureId } from '#lib/features.ts';
import { feature } from '#lib/server/features.ts';

// Rutas accesibles sin sesión
// (/api/mcp se protege con su propio token, no con la sesión)
const PUBLIC = [/^\/login$/, /^\/privacidad$/, /^\/condiciones$/, /^\/licencia$/, /^\/api\/health$/, /^\/api\/auth\//, /^\/api\/hooks\//, /^\/api\/mcp$/, /^\/manifest\.webmanifest$/];

hookErrorLog();
if (config.demo) {
	const { startDemoBackends } = await import('#lib/server/demo/backends.ts');
	const { seedDemo } = await import('#lib/server/demo/seed.ts');
	startDemoBackends(DEMO_PORT);
	seedDemo();
}
startScheduler();

const V1_FEATURE: Record<string, FeatureId> = { files: 'archivos', freno: 'freno', projects: 'proyectos', push: 'trabajo', reminders: 'recordatorios' };

// Lo único que se deja hacer en la demo: preguntar a Claude (contesta con un texto fijo) y buscar
const DEMO_WRITES = [/^\/api\/assistant$/];

export const handle: Handle = async ({ event, resolve }) => {
	const { pathname } = event.url;
	const method = event.request.method;

	// API para apps propias (/api/v1): con token de app, sin sesión ni cookies (no aplica CSRF)
	if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) {
		const fail = (status: number, message: string) =>
			new Response(JSON.stringify({ error: message }), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
		if (!feature('apps')) return fail(404, 'La API para apps está apagada (Ajustes › Funciones)');
		// Cada grupo de rutas va con su función: /api/v1/files con Archivos, /api/v1/projects con Proyectos…
		const sub = V1_FEATURE[pathname.split('/')[3] ?? ''];
		if (sub && !feature(sub)) return fail(404, `${FEATURES.find((f) => f.id === sub)?.label ?? sub} está apagado en Ajustes › Funciones`);
		const token = verifyToken(event.request.headers.get('authorization'), clientIp(event.getClientAddress, event.request));
		if (!token) return fail(401, 'Token no válido o revocado');
		if (overLimit(token.id, /^\/api\/v1\/(chat|explain)/.test(pathname) ? 'chat' : 'any')) return fail(429, 'Demasiadas peticiones, espera un momento');
		event.locals.session = null;
		event.locals.apiToken = { id: token.id, name: token.name, scopes: token.scopes };
		const res = await resolve(event);
		res.headers.set('Cache-Control', 'no-store');
		res.headers.set('X-Content-Type-Options', 'nosniff');
		return res;
	}

	// Protección CSRF para cualquier petición que modifique datos
	if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !pathname.startsWith('/api/hooks/') && pathname !== '/api/mcp') {
		const origin = event.request.headers.get('origin');
		if (origin !== config.origin && origin !== event.url.origin) {
			error(403, 'Origen no permitido');
		}
	}

	// Modo demo: sin login y de solo lectura (nadie puede dejarle nada escrito al siguiente que entre)
	if (config.demo && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !DEMO_WRITES.some((r) => r.test(pathname))) {
		error(403, 'Esto es una demo con datos de ejemplo: los cambios no se guardan');
	}
	const session = config.demo ? { id: 'demo' } : validateSession(event.cookies);
	event.locals.session = session;

	const isPublic = PUBLIC.some((r) => r.test(pathname));
	if (!session && !isPublic) {
		if (pathname.startsWith('/api/')) error(401, 'Sesión no válida');
		redirect(303, '/login');
	}
	if (session && pathname === '/login' && !event.url.searchParams.has('setup')) {
		redirect(303, '/');
	}

	// Funciones apagadas en Ajustes › Funciones: ni su página ni su API
	const feat = featureOfPath(pathname);
	if (feat && !feature(feat)) {
		const label = FEATURES.find((f) => f.id === feat)?.label ?? feat;
		if (pathname.startsWith('/api/')) error(404, `«${label}» está apagado en Ajustes › Funciones`);
		redirect(303, `/ajustes/funciones?apagada=${feat}`);
	}

	// Tema y acento se pintan en el HTML para que no haya parpadeo al cargar
	const theme = ['light', 'dark'].includes(getSetting('ui.theme')) ? getSetting('ui.theme') : 'system';
	const lang = uiLang();
	const accent = /^#[0-9a-fA-F]{6}$/.test(getSetting('ui.accent')) ? getSetting('ui.accent') : '#D4F23C';
	const response = await resolve(event, {
		// Con otro idioma, la página llega oculta un instante hasta que el navegador la traduce
		// (si no hay JavaScript, se enseña sola en español a los dos segundos)
		transformPageChunk: ({ html }) =>
			html.replace('<html lang="es">', `<html lang="${lang}"${lang === 'es' ? '' : ' data-i18n="pending"'} data-theme="${theme}" style="--accent:${accent}">`)
	});
	// El cuerpo de un correo se pinta en un iframe de esta misma web (ya va aislado con su propia CSP)
	// y los PDF de Archivos se ven en un iframe de la propia página
	response.headers.set('X-Frame-Options', /^\/api\/mail\/[^/]+\/view$/.test(pathname) || pathname === '/api/files/raw' ? 'SAMEORIGIN' : 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	// Solo HTTPS a partir de la primera visita (por si Cloudflare no lo pone). Auditoría B4.
	if (config.origin.startsWith('https://')) response.headers.set('Strict-Transport-Security', 'max-age=31536000');
	if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
	response.headers.set(
		'Permissions-Policy',
		'camera=(), microphone=(self), geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)'
	);
	// (los archivos de /archivos y las carátulas traen su propia caché: con la misma URL no cambian nunca)
	if (pathname.startsWith('/api/') && pathname !== '/api/files/raw' && !(pathname === '/api/ocio/caratula' && response.ok)) response.headers.set('Cache-Control', 'no-store');
	// La pantalla de llamada abre un WebSocket con este mismo dominio (/voz/call).
	// Algunos navegadores no cuentan wss: dentro de 'self', así que lo añadimos explícito.
	const csp = response.headers.get('content-security-policy');
	if (csp && config.voiceUrl) {
		try {
			const o = new URL(config.origin);
			response.headers.set('content-security-policy', csp.replace(/connect-src ([^;]*)/, `connect-src $1 ${o.protocol === 'http:' ? 'ws:' : 'wss:'}//${o.host}`));
		} catch {
			/* ORIGIN mal escrito */
		}
	}
	return response;
};
