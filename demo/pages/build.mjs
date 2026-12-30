// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Convierte el modo demo en una web estática para GitHub Pages: arranca la demo, visita todas sus
// páginas y guarda lo que contestan la web y la API.
//   DEMO_BASE=/personal-dash npm run demo:pages   → demo-pages/   (DEMO_BASE=/ si va en la raíz de un dominio)
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '../..');
const OUT = join(ROOT, 'demo-pages');
if (!/^\/[\w.-]*$/.test(process.env.DEMO_BASE ?? '')) throw new Error('Falta DEMO_BASE: / o, p. ej., /personal-dash (la misma al compilar)');
/** La carpeta, sin barra final: '' en la raíz de un dominio */
const BASE = process.env.DEMO_BASE === '/' ? '' : process.env.DEMO_BASE;
const PORT = 4455;
const ORIGIN = `http://localhost:${PORT}`;
/** La dirección que sale escrita en Ajustes */
const PUBLIC = 'https://dash.example.com';
const data = mkdtempSync(join(tmpdir(), 'demo-'));

const server = spawn('node', ['server.js'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, DEMO: '1', DATA_DIR: data, PORT: String(PORT), ORIGIN: PUBLIC, RP_ID: 'dash.example.com' } });
const stop = () => server.kill('SIGKILL');
process.on('exit', stop);

const get = (path) => fetch(`${ORIGIN}${BASE}${path}`, { redirect: 'manual' });
for (let i = 0; ; i++) {
	if (await get('/api/health').then((r) => r.ok, () => false)) break;
	if (i > 60) throw new Error('La demo no arranca');
	await new Promise((r) => setTimeout(r, 500));
}

rmSync(OUT, { recursive: true, force: true });
const client = [join(ROOT, 'build/client', BASE), join(ROOT, 'build/client')].find((d) => existsSync(join(d, '_app')));
cpSync(client, OUT, { recursive: true, filter: (f) => !/\.(gz|br)$/.test(f) && !f.endsWith('service-worker.js') });
mkdirSync(join(OUT, '_demo'), { recursive: true });

const save = (file, body) => {
	mkdirSync(dirname(join(OUT, file)), { recursive: true });
	writeFileSync(join(OUT, file), body);
};
const map = {};
const EXT = { 'application/json': 'json', 'text/html': 'html', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/calendar': 'ics' };
/** Lo mismo que key() en shim.js */
const key = (path) => {
	const u = new URL(path, 'http://x');
	const q = [...u.searchParams].filter(([k]) => k !== 'fresh' && !(u.pathname === '/api/files/raw' && k !== 'path')).sort(([a], [b]) => (a < b ? -1 : 1));
	return u.pathname + (q.length ? '?' + new URLSearchParams(q) : '');
};
const keep = (k, type, body) => {
	const name = `${createHash('sha1').update(k).digest('hex').slice(0, 14)}.${EXT[type.split(';')[0]] ?? 'bin'}`;
	save(`_demo/${name}`, body);
	map[k] = name;
};
const unescape = (s) => s.replaceAll('&amp;', '&').replaceAll('&quot;', '"');

// ---- API -----------------------------------------------------------------------------------
const missing = [];
async function apiGet(path) {
	const k = key(path);
	if (map[k] !== undefined) return null;
	map[k] = '';
	const r = await get(path);
	const type = r.headers.get('content-type') ?? '';
	if (!r.ok) {
		delete map[k];
		missing.push(`${r.status} ${path}`);
		return null;
	}
	const buf = Buffer.from(await r.arrayBuffer());
	keep(k, type, buf);
	return type.includes('json') ? JSON.parse(buf.toString()) : null;
}

// ---- Páginas ---------------------------------------------------------------------------------
const START = ['/', '/llamada', '/bienvenida', '/privacidad', '/condiciones', '/licencia', '/objetivos/diario', '/regalos', '/cerebro', '/repaso', '/avisos', '/archivos'];
const seen = new Set();
const queue = [...START];
const today = Date.now();
/** Los calendarios y los meses no se acaban nunca: dos meses a cada lado */
const near = (path) => {
	const d = path.match(/=(\d{4}-\d{2}(?:-\d{2})?)/)?.[1];
	return !d || Math.abs(new Date(d.length === 7 ? `${d}-15` : d).getTime() - today) < 62 * 86_400_000;
};
const push = (href, from) => {
	if (href.startsWith('?')) href = from.split('?')[0] + href;
	if (!href.startsWith('/') || href.startsWith('//')) return;
	let p = unescape(href).split('#')[0];
	if (p === BASE || p.startsWith(`${BASE}/`)) p = p.slice(BASE.length) || '/';
	if (/^\/(api|_app|login)(\/|$)/.test(p) || (!p.startsWith('/archivos/') && /\.\w{2,12}$/.test(p.split('?')[0]))) return;
	const k = key(p);
	if (!seen.has(k) && near(k) && seen.size < 600) queue.push(k);
};
const redirectTo = (loc) => (loc.startsWith('/') && !loc.startsWith(`${BASE}/`) ? BASE + loc : loc);

const pages = [];
async function visit(k) {
	const [path, q] = k.split('?');
	const suffix = q ? `?${q}` : '';
	const dir = path === '/' ? '' : path;
	const [html, json] = await Promise.all([get(k), get(`${dir}/__data.json${suffix}`)]);
	const dataText = (await json.text()).replace(/("type":"redirect","location":")(\/[^"]*)/g, (_, a, loc) => a + redirectTo(loc));
	if (q) keep(`${dir}/__data.json?${q}`, 'application/json', dataText);
	else save(decodeURIComponent(`${dir}/__data.json`), dataText);
	if (/^\/archivos\/.*\.\w+$/.test(path)) await apiGet(`/api/files/raw?path=${path.slice(10)}`);
	if (html.status >= 300 && html.status < 400) {
		const to = redirectTo(html.headers.get('location'));
		push(to, k);
		if (!q) save(`${dir || '/index'}.html`, `<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=${to}"><a href="${to}">Seguir</a>`);
		return;
	}
	const text = await html.text();
	if (!html.ok) return missing.push(`${html.status} ${k}`);
	for (const m of text.matchAll(/\shref="([^"]+)"/g)) push(m[1], k);
	for (const m of text.matchAll(/\ssrc="(\/api\/[^"]+)"/g)) await apiGet(unescape(m[1]));
	if (!q) pages.push([`${dir || '/index'}.html`, text]);
}
while (queue.length) {
	const lote = [...new Set(queue.splice(0, 8))].filter((k) => !seen.has(k));
	lote.forEach((k) => seen.add(k));
	await Promise.all(lote.map(visit));
}

// ---- Lo que la web pide al usarla --------------------------------------------------------------
const year = new Date().getFullYear();
await Promise.all(
	['/api/events', '/api/services', '/api/health', '/api/diagnostics', '/api/printer', '/api/files?trash=1', '/api/mail?counts=1', `/api/diario`, `/api/diario?year=${year}`, `/api/diario?year=${year - 1}`, ...['all', 'actualidad', 'ciber'].map((c) => `/api/news/brief?cat=${c}`)].map(apiGet)
);
for (const mode of ['dash', 'plain']) for (const c of (await apiGet(`/api/chats?mode=${mode}&q=`)) ?? []) await apiGet(`/api/chats/${c.id}`);
for (const account of ['', '1', '2', '3', '4'])
	for (const unread of ['', '1']) {
		const p = new URLSearchParams();
		if (account) p.set('account', account);
		if (unread) p.set('unread', unread);
		const list = await apiGet(`/api/mail${p.size ? `?${p}` : ''}`);
		for (const it of list?.items ?? []) {
			const m = await apiGet(`/api/mail/${it.ref}`);
			if (!m) continue;
			await Promise.all([apiGet(`/api/mail/${it.ref}/view`), apiGet(`/api/mail/${it.ref}/view?img=1`), ...(m.attachments ?? []).map((a, i) => apiGet(`/api/mail/${it.ref}/att/${a.index ?? i}`))]);
		}
	}
// El buscador (⌘K): se pregunta por todas las parejas de letras y el navegador filtra
const LETTERS = [...'abcdefghijklmnopqrstuvwxyz'];
const VOWELS = [...'aeiou'];
async function index(pairs, slow) {
	const groups = {};
	const ask = async (q) => {
		const r = await get(`/api/search?q=${q}${slow ? '&slow=1' : ''}`);
		if (!r.ok) return;
		for (const g of (await r.json()).groups) {
			const at = (groups[g.id] ??= { id: g.id, label: g.label, items: new Map() });
			for (const it of g.items) at.items.set(`${it.href ?? it.chat}|${it.title}`, it);
		}
	};
	for (let i = 0; i < pairs.length; i += 12) await Promise.all(pairs.slice(i, i + 12).map(ask));
	return Object.values(groups).map((g) => ({ ...g, items: [...g.items.values()] }));
}
const [quick, slow] = await Promise.all([index(LETTERS.flatMap((a) => LETTERS.map((b) => a + b)), false), index(LETTERS.flatMap((a) => VOWELS.map((b) => a + b)), true)]);
keep('/api/search', 'application/json', JSON.stringify({ quick, slow }));

// El chat de la demo contesta siempre lo mismo: se pregunta una vez y se guarda
const { job } = await (await fetch(`${ORIGIN}${BASE}/api/assistant`, { method: 'POST', headers: { 'content-type': 'application/json', origin: PUBLIC }, body: JSON.stringify({ messages: [{ role: 'user', content: 'Hola' }], job: true }) })).json();
for (let i = 0; i < 40; i++) {
	const r = await (await get(`/api/assistant/jobs/${job}`)).json();
	if (JSON.stringify(r).includes('demo con datos')) {
		keep('/api/assistant/jobs/demo', 'application/json', JSON.stringify(r));
		break;
	}
	await new Promise((r) => setTimeout(r, 250));
}
if (!map['/api/assistant/jobs/demo']) throw new Error('El chat de la demo no ha contestado');

// ---- Guardar -------------------------------------------------------------------------------------
for (const [file, text] of pages) {
	const html = text
		.replace(/(\s(?:href|src)=")(\/(?!\/)[^"]*)"/g, (all, a, v) => {
			if (v.startsWith('/api/')) return map[key(unescape(v))] ? `${a}${BASE}/_demo/${map[key(unescape(v))]}"` : `${a}#"`;
			if (v === BASE || v.startsWith(`${BASE}/`)) return all;
			return `${a}${BASE}${v}"`;
		})
		.replace('<head>', `<head><script src="${BASE}/_demo/shim.js"></script>`);
	save(decodeURIComponent(file), html);
}
save('_demo/shim.js', readFileSync(join(HERE, 'shim.js'), 'utf8').replace('__BASE__', BASE).replace('__MAPA__', () => JSON.stringify(map)));
const manifest = join(OUT, 'manifest.webmanifest');
writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/"(\/[^"/][^"]*|\/)"/g, (_, p) => `"${BASE}${p}"`));
save('404.html', `<!doctype html><meta charset="utf-8"><title>dash.</title><script>location.replace('${BASE}/')</script><a href="${BASE}/">Ir a la demo</a>`);
save('.nojekyll', '');
stop();
rmSync(data, { recursive: true, force: true });
console.log(`${pages.length} páginas y ${Object.keys(map).length} respuestas en demo-pages/`);
if (missing.length) console.log(`Sin guardar:\n  ${[...new Set(missing)].join('\n  ')}`);
process.exit(0);
