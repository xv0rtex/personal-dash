// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El lector del cerebro: el ÚNICO sitio por donde el dashboard lee el vault (chat, Telegram, voz,
// resumen del día, MCP del Mac, pestaña Cerebro y su API). Lo que no pase por aquí no lee el vault.
//
// Reglas (AGENTS.md › «Datos sensibles» y la decisión del usuario):
// - Solo se lee wiki/, output/ y el inbox del mes (raw/inbox/inbox-<agente>-AAAA-MM.md). Nada más de raw/.
// - Una nota con `privado: true` no sale nunca: ni al leerla (por ruta, nombre o alias), ni en
//   búsquedas, listados, árbol o backlinks, ni siguiendo un [[enlace]] desde otra nota.
// - Si el frontmatter está roto o la nota no se puede leer, se trata como privada. En wiki/,
//   una nota sin frontmatter también (allí todas lo llevan).
// - Lo privado responde igual que lo que no existe, para no delatar que está.
// - Nunca fuera del vault, por carpetas ocultas (.obsidian, .git…) ni por enlaces simbólicos.
//
// Sin dependencias del resto del servidor (solo node:fs y node:path) para poder probarlo con
// `node --test`. La raíz sale de CEREBRO_PATH, como en config.ts.
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync, watch, type Dirent, type FSWatcher } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

// ---- Raíz y rutas seguras ------------------------------------------------------------------

/** Carpetas que nunca se tocan ni se enseñan */
const HIDDEN = new Set(['.obsidian', '.git', '.stversions', '.stfolder', '.trash', '.cerebro']);

const rootDir = () => (process.env.CEREBRO_PATH ?? '').trim().replace(/\/+$/, '');

/** ¿Hay vault montado? */
export function lectorReady(): boolean {
	const r = rootDir();
	if (!r) return false;
	try {
		return statSync(r).isDirectory();
	} catch {
		return false;
	}
}

let realRoot: { dir: string; real: string } | null = null;
function rootReal(): string {
	const dir = rootDir();
	if (!realRoot || realRoot.dir !== dir) realRoot = { dir, real: realpathSync(dir) };
	return realRoot.real;
}

/** Error de «no está» (lo mismo si no existe, si es privada o si está fuera de lo que se puede leer) */
export class NotFound extends Error {
	constructor(msg = 'No encuentro esa nota en el cerebro.') {
		super(msg);
		this.name = 'NotFound';
	}
}

/** Ruta relativa limpia («wiki/ahora.md»), sin .., absolutas, nulos ni carpetas ocultas */
function cleanRel(rel: string): string[] {
	const clean = String(rel ?? '')
		.replace(/\\/g, '/')
		.replace(/^\/+/, '')
		.trim();
	if (!clean || clean.includes('\0') || isAbsolute(clean)) throw new Error('Ruta no válida');
	const parts = clean.split('/').filter((x) => x && x !== '.');
	if (!parts.length) throw new Error('Ruta no válida');
	if (parts.some((x) => x === '..' || HIDDEN.has(x))) throw new Error('Ruta no permitida');
	return parts;
}

/**
 * Ruta absoluta segura dentro del vault. Falla si se sale, si pasa por una carpeta oculta o si
 * algún tramo es un enlace simbólico. `mustExist`: que exista ya. La usa también la escritura del inbox.
 */
export function vaultPath(rel: string, opts: { mustExist?: boolean } = {}): string {
	if (!lectorReady()) throw new Error('El cerebro no está disponible (CEREBRO_PATH)');
	const parts = cleanRel(rel);
	const root = rootReal();
	const full = resolve(root, ...parts);
	const r = relative(root, full);
	if (!r || r.startsWith('..') || isAbsolute(r)) throw new Error('Ruta fuera del cerebro');
	let cur = root;
	for (const p of parts) {
		cur = cur + sep + p;
		let st;
		try {
			st = lstatSync(cur);
		} catch {
			if (opts.mustExist) throw new NotFound();
			break;
		}
		if (st.isSymbolicLink()) throw new Error('Ruta no permitida (enlace simbólico)');
	}
	if (existsSync(full)) {
		const rr = relative(root, realpathSync(full));
		if (rr.startsWith('..') || isAbsolute(rr)) throw new Error('Ruta fuera del cerebro');
	}
	return full;
}

// ---- Qué se puede leer ------------------------------------------------------------------------

const TEXT_EXT = /\.(md|markdown|txt)$/i;
const READ_TOPS = ['wiki', 'output'] as const;

/** AAAA-MM en Madrid */
function monthNow(now = new Date()): string {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(now).slice(0, 7);
}

const INBOX_RE = /^raw\/inbox\/inbox-[a-z0-9]+-(\d{4}-\d{2})\.md$/;

/** ¿Este archivo (ruta relativa normalizada) se puede leer? wiki/, output/, el inbox del mes y las normas */
function fileInScope(rel: string): boolean {
	if (!TEXT_EXT.test(rel)) return false;
	if (rel === 'AGENTS.md') return true;
	const top = rel.split('/')[0];
	if ((READ_TOPS as readonly string[]).includes(top)) return true;
	const m = rel.match(INBOX_RE);
	return !!m && m[1] === monthNow();
}

/** ¿Esta carpeta se puede listar? wiki/, output/ (y lo de dentro) y raw/inbox */
function dirInScope(rel: string): boolean {
	const top = rel.split('/')[0];
	return (READ_TOPS as readonly string[]).includes(top) || rel === 'raw/inbox';
}

// ---- Frontmatter y privacidad ---------------------------------------------------------------

export type Frontmatter = Record<string, string | string[]>;
export type ParsedNote = { state: 'none' | 'ok' | 'broken'; fm: Frontmatter; body: string };

const unquote = (s: string) => s.trim().replace(/^["'](.*)["']$/, '$1');

/**
 * Frontmatter YAML (el que usa el vault: `clave: valor`, listas `[a, b]` o con guiones). Estricto:
 * si algo no encaja (sin cerrar, tabuladores, claves repetidas, corchetes sin cerrar, líneas
 * raras), devuelve `broken` y la nota se trata como privada.
 */
export function parseFrontmatter(text: string): ParsedNote {
	const t = text.replace(/^﻿/, '');
	const lines = t.split(/\r?\n/);
	if (lines[0]?.trimEnd() !== '---') return { state: 'none', fm: {}, body: t };
	let end = -1;
	for (let i = 1; i < Math.min(lines.length, 500); i++) {
		const l = lines[i].trimEnd();
		if (l === '---' || l === '...') {
			end = i;
			break;
		}
	}
	if (end < 0) return { state: 'broken', fm: {}, body: t };
	const fm: Frontmatter = {};
	const seen = new Set<string>();
	let last: string | null = null;
	let broken = false;
	for (let i = 1; i < end; i++) {
		const raw = lines[i];
		if (/^\t/.test(raw) || raw.includes('\t-')) {
			broken = true;
			break;
		}
		if (!raw.trim() || /^\s*#/.test(raw)) continue;
		const item = raw.match(/^\s*-\s+(.*)$/) ?? raw.match(/^\s*-$/);
		if (item) {
			if (!last) {
				broken = true;
				break;
			}
			const cur = fm[last];
			const v = unquote((item[1] ?? '').replace(/\s+#.*$/, ''));
			fm[last] = [...(Array.isArray(cur) ? cur : cur ? [cur] : []), v];
			continue;
		}
		const kv = raw.match(/^([A-Za-zÀ-ÿ_][\wÀ-ÿ.-]*)\s*:(?:\s+(.*)|\s*)$/);
		if (kv) {
			const key = kv[1];
			const lk = key.toLowerCase();
			if (seen.has(lk)) {
				broken = true;
				break;
			}
			seen.add(lk);
			last = key;
			const v = (kv[2] ?? '').replace(/\s+#.*$/, '').trim();
			if (v.startsWith('[')) {
				if (!v.endsWith(']')) {
					broken = true;
					break;
				}
				fm[key] = v
					.slice(1, -1)
					.split(',')
					.map(unquote)
					.filter(Boolean);
			} else fm[key] = unquote(v);
			continue;
		}
		// Línea con sangría: valor de la clave anterior (texto en varias líneas). Se acepta y se ignora.
		// («privado:» con el valor en la línea siguiente también cuenta: se queda con ese valor)
		if (/^\s+\S/.test(raw) && last) {
			const cur = fm[last];
			if (typeof cur === 'string' && ['', '|', '>', '|-', '>-'].includes(cur)) fm[last] = raw.trim();
			continue;
		}
		broken = true;
		break;
	}
	const body = lines.slice(end + 1).join('\n');
	return { state: broken ? 'broken' : 'ok', fm: broken ? {} : fm, body };
}

/** Para la interfaz: frontmatter y cuerpo (lo roto se enseña como texto) */
export function parseNote(text: string): { fm: Frontmatter; body: string } {
	const p = parseFrontmatter(text);
	return { fm: p.fm, body: p.state === 'broken' ? text : p.body };
}

const PRIVATE_KEYS = ['privado', 'private'];
const PUBLIC_VALUES = new Set(['false', 'no', '0', 'off']);

/**
 * ¿Es privada esta nota? `privado` (o `private`) con cualquier valor que no sea claramente falso,
 * el frontmatter roto, o una nota de wiki/ sin frontmatter.
 */
export function isPrivateText(text: string, rel: string): boolean {
	const p = parseFrontmatter(text);
	if (p.state === 'broken') return true;
	if (p.state === 'none') return rel.startsWith('wiki/');
	for (const [k, v] of Object.entries(p.fm)) {
		if (!PRIVATE_KEYS.includes(k.toLowerCase())) continue;
		const val = Array.isArray(v) ? v.join(',') : v;
		if (!PUBLIC_VALUES.has(val.trim().toLowerCase())) return true;
	}
	return false;
}

// ---- Recorrer las notas legibles (con caché por fecha y tamaño) -------------------------------

type Entry = { rel: string; full: string; mtime: number; size: number; private: boolean; fm: Frontmatter; aliases: string[]; title?: string };
const cache = new Map<string, Entry>();

/** Lee y clasifica un archivo; si no se puede leer, privado */
function entryFor(rel: string, full: string): Entry {
	let st;
	try {
		st = lstatSync(full);
	} catch {
		return { rel, full, mtime: 0, size: 0, private: true, fm: {}, aliases: [] };
	}
	if (!st.isFile()) return { rel, full, mtime: 0, size: 0, private: true, fm: {}, aliases: [] };
	const hit = cache.get(full);
	if (hit && hit.mtime === st.mtimeMs && hit.size === st.size && hit.rel === rel) return hit;
	let text: string;
	try {
		text = readFileSync(full, 'utf8');
	} catch {
		const e = { rel, full, mtime: st.mtimeMs, size: st.size, private: true, fm: {}, aliases: [] };
		cache.set(full, e);
		return e;
	}
	const priv = isPrivateText(text, rel);
	const fm = priv ? {} : parseFrontmatter(text).fm;
	const al = fm.aliases ?? fm.alias ?? [];
	const title = priv ? undefined : text.match(/^#\s+(.+)$/m)?.[1]?.trim();
	const e: Entry = { rel, full, mtime: st.mtimeMs, size: st.size, private: priv, fm, aliases: (Array.isArray(al) ? al : [al]).filter(Boolean), title };
	cache.set(full, e);
	return e;
}

/** Todos los archivos de texto de wiki/ y output/ (más el inbox del mes si `inbox`), privados incluidos */
function allEntries(opts: { inbox?: boolean } = {}): Entry[] {
	if (!lectorReady()) return [];
	const root = rootReal();
	const out: Entry[] = [];
	const go = (dir: string, rel: string, depth: number) => {
		if (depth > 10 || out.length > 8000) return;
		let list: Dirent[];
		try {
			list = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const d of list.sort((a, b) => a.name.localeCompare(b.name))) {
			if (d.name.startsWith('.') || d.isSymbolicLink()) continue;
			const r = `${rel}/${d.name}`;
			if (d.isDirectory()) go(join(dir, d.name), r, depth + 1);
			else if (d.isFile() && fileInScope(r)) out.push(entryFor(r, join(dir, d.name)));
		}
	};
	for (const top of READ_TOPS) {
		const d = join(root, top);
		try {
			if (lstatSync(d).isDirectory()) go(d, top, 0);
		} catch {
			/* no existe */
		}
	}
	if (opts.inbox) {
		const d = join(root, 'raw', 'inbox');
		try {
			if (!lstatSync(join(root, 'raw')).isSymbolicLink() && lstatSync(d).isDirectory()) go(d, 'raw/inbox', 0);
		} catch {
			/* no existe */
		}
	}
	return out;
}

/** Las notas legibles (nunca las privadas) */
export function publicNotes(opts: { inbox?: boolean } = {}): { path: string; fm: Frontmatter; aliases: string[]; mtime: number }[] {
	return allEntries(opts)
		.filter((e) => !e.private)
		.map((e) => ({ path: e.rel, fm: e.fm, aliases: e.aliases, mtime: e.mtime }));
}

const baseName = (rel: string) => rel.split('/').pop()!.replace(/\.(md|markdown|txt)$/i, '');
export const fold = (s: string) =>
	String(s ?? '')
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.trim();

/** Nombres (base y alias) de las notas privadas, para no seguir ni enseñar enlaces hacia ellas */
function privateNames(): Set<string> {
	const s = new Set<string>();
	for (const e of allEntries()) {
		if (!e.private) continue;
		s.add(fold(baseName(e.rel)));
		s.add(fold(e.rel.replace(/\.(md|markdown|txt)$/i, '')));
	}
	return s;
}

const WIKILINK = /!?\[\[([^\]|#\n]+)(#[^\]|\n]*)?(?:\|([^\]\n]*))?\]\]/g;

/**
 * Quita de un texto las LÍNEAS que enlazan a notas privadas: una línea que enlaza a privado.md suele
 * hablar de lo que hay dentro (p. ej. «- [[privado]]: añadido …» en log.md), así que fuera entera.
 */
function linksPrivate(line: string, priv: Set<string>): boolean {
	if (!priv.size || !line.includes('[[')) return false;
	for (const m of line.matchAll(WIKILINK)) {
		const t = fold(m[1].trim().replace(/\.md$/i, ''));
		if (priv.has(t) || priv.has(fold(t.split('/').pop() ?? ''))) return true;
	}
	return false;
}
function scrubLinks(text: string, priv = privateNames()): string {
	if (!priv.size) return text;
	return text
		.split('\n')
		.filter((l) => !linksPrivate(l, priv))
		.join('\n');
}

// ---- Leer ---------------------------------------------------------------------------------------

/** Una nota legible por su ruta relativa (o NotFound) */
function readPublic(rel: string): { entry: Entry; text: string } {
	const norm = cleanRel(rel).join('/');
	if (!fileInScope(norm)) throw new NotFound();
	const full = vaultPath(norm, { mustExist: true });
	let st;
	try {
		st = statSync(full);
	} catch {
		throw new NotFound();
	}
	if (!st.isFile()) throw new NotFound();
	let text: string;
	try {
		text = readFileSync(full, 'utf8');
	} catch {
		throw new NotFound();
	}
	// Se mira el contenido de ahora mismo, no una caché que pueda estar vieja
	if (isPrivateText(text, norm)) throw new NotFound();
	const entry = entryFor(norm, full);
	return { entry, text };
}

/** De «[[nombre|texto]]», «nombre», «wiki/x» o «wiki/x.md» a la ruta de una nota legible (o null) */
export function resolveNote(ref: string): string | null {
	const raw = String(ref ?? '')
		.trim()
		.replace(/^!?\[\[|\]\]$/g, '')
		.split('|')[0]
		.split('#')[0]
		.trim();
	if (!raw) return null;
	if (raw.includes('/') || TEXT_EXT.test(raw)) {
		for (const cand of TEXT_EXT.test(raw) ? [raw] : [`${raw}.md`, raw]) {
			try {
				readPublic(cand);
				return cleanRel(cand).join('/');
			} catch {
				/* siguiente */
			}
		}
		if (raw.includes('/')) return null;
	}
	const want = fold(raw.replace(/\.md$/i, ''));
	if (!want) return null;
	// Si coincide con una nota privada (nombre o alias), no se resuelve a nada: ni a otra con el mismo nombre
	const entries = allEntries({ inbox: true });
	const matches = (e: Entry) => fold(baseName(e.rel)) === want || e.aliases.some((a) => fold(a) === want);
	if (entries.some((e) => e.private && matches(e))) return null;
	const hits = entries.filter((e) => !e.private && matches(e));
	if (!hits.length) {
		// Por alias con artículos («el TFG») o por principio de palabra único («Camps»), del índice de wiki/
		const r = findByAlias(raw);
		return r && 'path' in r ? r.path : null;
	}
	// Primero wiki/, luego output/
	hits.sort((a, b) => Number(!a.rel.startsWith('wiki/')) - Number(!b.rel.startsWith('wiki/')) || a.rel.localeCompare(b.rel));
	return hits[0].rel;
}

export type NoteRead = { path: string; text: string; fm: Frontmatter; body: string; mtime: number; size: number };

/** Lee una nota legible por ruta, nombre o alias. Los enlaces a notas privadas salen como texto. */
export function readNote(ref: string, max = 20_000): NoteRead {
	const path = resolveNote(ref);
	if (!path) throw new NotFound();
	const { entry, text: full } = readPublic(path);
	const clean = scrubLinks(full);
	const text = clean.length > max ? `${clean.slice(0, max)}\n\n[… recortado: la nota sigue, ${clean.length - max} caracteres más]` : clean;
	const p = parseFrontmatter(clean);
	return { path, text, fm: p.fm, body: p.body, mtime: entry.mtime, size: entry.size };
}

/** Lee una nota si se puede (si no, null): para el contexto */
export function maybeNote(ref: string, max: number): string | null {
	try {
		const t = readNote(ref, max).text.trim();
		return t || null;
	} catch {
		return null;
	}
}

/** Lista una carpeta legible: subcarpetas y notas que no son privadas */
export function listDir(rel: string): { path: string; dirs: string[]; files: string[] } {
	const norm = cleanRel(rel).join('/');
	if (!dirInScope(norm)) throw new NotFound('No encuentro esa carpeta en el cerebro.');
	const full = vaultPath(norm, { mustExist: true });
	if (!statSync(full).isDirectory()) throw new NotFound('No encuentro esa carpeta en el cerebro.');
	const dirs: string[] = [];
	const files: string[] = [];
	for (const d of readdirSync(full, { withFileTypes: true })) {
		if (d.name.startsWith('.') || d.isSymbolicLink()) continue;
		const r = `${norm}/${d.name}`;
		if (d.isDirectory()) {
			if (dirInScope(r)) dirs.push(d.name);
		} else if (d.isFile() && fileInScope(r) && !entryFor(r, join(full, d.name)).private) files.push(d.name);
	}
	return { path: norm, dirs: dirs.sort(), files: files.sort() };
}

/** Para las IAs: lee una nota o, si es una carpeta, la lista (como texto) */
export function readForAssistant(ref: string, max = 20_000): string {
	const raw = String(ref ?? '').trim();
	const asDir = raw.replace(/\/+$/, '');
	if (raw.endsWith('/') || (asDir.includes('/') && !TEXT_EXT.test(asDir)) || (READ_TOPS as readonly string[]).includes(asDir)) {
		try {
			const l = listDir(asDir);
			const items = [...l.dirs.map((d) => `${d}/`), ...l.files];
			return items.length ? `Carpeta ${l.path}/:\n${items.join('\n')}` : `La carpeta ${l.path} está vacía.`;
		} catch (e) {
			if (raw.endsWith('/')) throw e;
		}
	}
	const n = readNote(raw, max);
	return `${n.path}:\n${n.text}`;
}

// ---- Buscar, enlaces y árbol -----------------------------------------------------------------

export type VaultHit = { path: string; line: number; text: string };

/** Búsqueda de texto en lo legible: líneas con todas las palabras (sin tildes); si no hay, con alguna */
export function search(query: string, limit = 25): VaultHit[] {
	const words = fold(query)
		.split(/[\s,;]+/)
		.filter((w) => w.length > 1);
	if (!words.length) return [];
	const priv = privateNames();
	const strict: VaultHit[] = [];
	const loose: VaultHit[] = [];
	for (const e of allEntries({ inbox: true })) {
		if (e.private || e.rel === 'AGENTS.md') continue;
		let text: string;
		try {
			if (e.size > 2_000_000) continue;
			text = readFileSync(e.full, 'utf8');
		} catch {
			continue;
		}
		// Se vuelve a mirar el contenido leído ahora, por si ha cambiado desde la caché
		if (isPrivateText(text, e.rel)) continue;
		const name = fold(e.rel);
		const lines = text.split('\n');
		for (let i = 0; i < lines.length; i++) {
			if (linksPrivate(lines[i], priv)) continue;
			const l = fold(lines[i]);
			if (words.every((w) => `${name} ${l}`.includes(w))) strict.push({ path: e.rel, line: i + 1, text: lines[i].trim().slice(0, 300) });
			else if (strict.length < limit && loose.length < limit * 2 && words.some((w) => l.includes(w))) loose.push({ path: e.rel, line: i + 1, text: lines[i].trim().slice(0, 300) });
		}
		if (strict.length >= limit * 4) break;
	}
	return (strict.length ? strict : loose).slice(0, limit);
}

/** Notas legibles que enlazan a esta. Si la nota es privada (o no se puede leer), ninguna. */
export function backlinks(rel: string, limit = 50): { path: string; text: string }[] {
	let target: string;
	try {
		target = readNote(rel, 1).path;
	} catch {
		return [];
	}
	const name = fold(baseName(target));
	const priv = privateNames();
	const out: { path: string; text: string }[] = [];
	for (const e of allEntries()) {
		if (e.private || e.rel === target) continue;
		let text: string;
		try {
			text = readFileSync(e.full, 'utf8');
		} catch {
			continue;
		}
		if (isPrivateText(text, e.rel)) continue;
		for (const line of text.split('\n')) {
			if (linksPrivate(line, priv)) continue;
			let hit = false;
			for (const m of line.matchAll(WIKILINK)) if (fold(m[1].trim().replace(/\.md$/i, '')).split('/').pop() === name) hit = true;
			if (hit) {
				out.push({ path: e.rel, text: line.trim().slice(0, 240) });
				break;
			}
		}
		if (out.length >= limit) break;
	}
	return out;
}

export type TreeNode = { name: string; path: string; dir: boolean; children?: TreeNode[] };

/** Árbol de wiki/ u output/: carpetas y notas que no son privadas */
export function tree(top: 'wiki' | 'output'): TreeNode[] {
	const nodes = new Map<string, TreeNode>();
	const roots: TreeNode[] = [];
	const ensureDir = (path: string): TreeNode[] => {
		if (path === top) return roots;
		const hit = nodes.get(path);
		if (hit) return hit.children!;
		const parent = ensureDir(path.slice(0, path.lastIndexOf('/')));
		const n: TreeNode = { name: path.split('/').pop()!, path, dir: true, children: [] };
		nodes.set(path, n);
		parent.push(n);
		return n.children!;
	};
	for (const e of allEntries()) {
		if (e.private || !e.rel.startsWith(`${top}/`)) continue;
		ensureDir(e.rel.slice(0, e.rel.lastIndexOf('/'))).push({ name: baseName(e.rel), path: e.rel, dir: false });
	}
	const sort = (list: TreeNode[]) => {
		list.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, 'es') : a.dir ? -1 : 1));
		for (const n of list) if (n.children) sort(n.children);
		return list;
	};
	return sort(roots);
}

// ---- Inbox del mes, registro y revisar ----------------------------------------------------------

/** Las líneas de los inbox del mes en curso (todas las IAs), lo más nuevo primero */
export function inboxLines(max = 25): { agent: string; when: string; text: string; path: string }[] {
	const out: { agent: string; when: string; text: string; path: string }[] = [];
	for (const e of allEntries({ inbox: true })) {
		if (e.private || !e.rel.startsWith('raw/inbox/')) continue;
		let text: string;
		try {
			text = readFileSync(e.full, 'utf8');
		} catch {
			continue;
		}
		if (isPrivateText(text, e.rel)) continue;
		const agent = baseName(e.rel)
			.replace(/^inbox-/, '')
			.replace(/-\d{4}-\d{2}$/, '');
		for (const l of text.split('\n')) {
			const m = l.match(/^-\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s+·\s+(.*)$/);
			if (m) out.push({ agent, when: m[1], text: m[2], path: e.rel });
		}
	}
	return out.sort((a, b) => b.when.localeCompare(a.when)).slice(0, max);
}

/** El inbox del mes de un agente, tal cual (para no apuntar dos veces lo mismo) */
export function inboxText(agent: string, maxTail = 2500): string {
	const t = maybeNote(`raw/inbox/inbox-${agent}-${monthNow()}.md`, 400_000);
	return t ? t.slice(-maxTail) : '';
}

/** Las últimas entradas de wiki/log.md (las que empiezan por «## [») */
export function recentLog(max = 8): { title: string; lines: string[] }[] {
	const t = maybeNote('wiki/log.md', 400_000);
	if (!t) return [];
	return t
		.split(/^(?=## \[)/m)
		.filter((p) => p.startsWith('## ['))
		.slice(-max)
		.reverse()
		.map((p) => {
			const [head, ...rest] = p.trim().split('\n');
			return { title: head.replace(/^##\s*/, ''), lines: rest.map((l) => l.trim()).filter(Boolean).slice(0, 12) };
		});
}

export type Cambios = { entradas: { fecha: string; tipo: string; titulo: string }[]; notas: string[] };

/**
 * Lo registrado en wiki/log.md desde `desde` (AAAA-MM-DD, incluido): las entradas «## [fecha] tipo | título»
 * y las notas tocadas (el primer [[enlace]] de cada línea, con su título del índice). Los enlaces a
 * notas privadas ya llegan como texto (cerebro-lector), así que no cuentan.
 */
export function cambiosDesde(desde: string): Cambios {
	const t = maybeNote('wiki/log.md', 400_000);
	const out: Cambios = { entradas: [], notas: [] };
	if (!t) return out;
	const seen = new Set<string>();
	for (const part of t.split(/^(?=## \[)/m)) {
		const h = part.match(/^## \[(\d{4}-\d{2}-\d{2})\]\s*([^|\n]*?)\s*(?:\|\s*(.*))?$/m);
		if (!h || h[1] < desde) continue;
		out.entradas.push({ fecha: h[1], tipo: h[2].trim(), titulo: (h[3] ?? '').trim() });
		for (const line of part.split('\n').slice(1)) {
			const m = line.match(/^\s*[-*]\s+.*?\[\[([^\]|#\n]+)/);
			if (!m) continue;
			const name = m[1].trim();
			const hit = findByAlias(name);
			const key = hit && 'path' in hit ? hit.path : aliasKey(name);
			if (seen.has(key)) continue;
			seen.add(key);
			out.notas.push(hit && 'path' in hit ? (indexNote(hit.path)?.titulo ?? name) : name);
		}
	}
	return out;
}

/** Una línea para el resumen del día: lo apuntado en el cerebro desde ayer (o null si nada) */
export function lineaCambios(hoy = todayMadrid()): string | null {
	const ayer = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1, Number(hoy.slice(8, 10)) - 1)).toISOString().slice(0, 10);
	const c = cambiosDesde(ayer);
	if (!c.entradas.length) return null;
	const n = c.notas.length;
	if (!n) return `En tu cerebro desde ayer: ${c.entradas.length === 1 ? 'una entrada' : `${c.entradas.length} entradas`} en el registro (${c.entradas.map((e) => e.titulo || e.tipo).join(', ')}).`;
	const shown = c.notas.slice(0, 4);
	const rest = n - shown.length;
	const list = rest > 0 ? `${shown.join(', ')} y ${rest} más` : shown.length > 1 ? `${shown.slice(0, -1).join(', ')} y ${shown.at(-1)}` : shown[0];
	return `En tu cerebro desde ayer: ${n === 1 ? 'se ha actualizado' : `se han actualizado ${n} notas:`} ${list}.`;
}

/** Lo que queda por decidir en wiki/revisar.md (casillas sin marcar y viñetas sueltas) */
export function pendingReview(max = 30): string[] {
	const t = maybeNote('wiki/revisar.md', 200_000);
	if (!t) return [];
	return parseNote(t)
		.body.split('\n')
		.filter((l) => /^\s*[-*]\s+\[ \]\s+/.test(l) || (/^\s*[-*]\s+(?!\[[xX]\])/.test(l) && !/^\s*[-*]\s+\[[xX]\]/.test(l)))
		.map((l) => l.replace(/^\s*[-*]\s+(\[ \]\s+)?/, '').trim())
		.filter(Boolean)
		.slice(0, max);
}

/**
 * Archivos de conflicto de Syncthing en lo legible. Los de notas privadas no se nombran: solo
 * se cuentan (para avisar de que hay que mirarlos en Obsidian).
 */
export function conflicts(max = 30): { files: string[]; hidden: number } {
	const files: string[] = [];
	let hidden = 0;
	if (!lectorReady()) return { files, hidden };
	const root = rootReal();
	const go = (dir: string, rel: string, depth: number) => {
		if (depth > 10 || files.length >= max) return;
		let list: Dirent[];
		try {
			list = readdirSync(dir, { withFileTypes: true });
		} catch {
			return;
		}
		for (const d of list) {
			if (d.isSymbolicLink() || HIDDEN.has(d.name)) continue;
			const r = rel ? `${rel}/${d.name}` : d.name;
			if (d.isDirectory()) go(join(dir, d.name), r, depth + 1);
			else if (d.name.includes('.sync-conflict-')) {
				const e = entryFor(r, join(dir, d.name));
				if (e.private || !(r.startsWith('wiki/') || r.startsWith('output/'))) hidden++;
				else files.push(r);
			}
		}
	};
	go(root, '', 0);
	return { files, hidden };
}

// ---- Índice del frontmatter de wiki/ (en memoria) ------------------------------------------------
//
// Al arrancar (la primera vez que se pide) se lee el frontmatter de todas las notas de wiki/ y se
// guarda: ruta, tipo, estado, area, plazo, aliases, actualizado y título. Las privadas NO entran.
// Se rehace cuando cambian archivos: fs.watch sobre wiki/ (con 2 s de espera para juntar ráfagas,
// como las del bibliotecario o Syncthing) y, por si el aviso no llega, un repaso cada 5 minutos
// que compara fechas y tamaños.

export type IndexNote = {
	path: string;
	tipo: string | null;
	estado: string | null;
	area: string[];
	plazo: string | null;
	aliases: string[];
	actualizado: string | null;
	titulo: string;
};
type Index = { notes: IndexNote[]; byKey: Map<string, Set<string>>; byPath: Map<string, IndexNote>; stamp: string; builtAt: number };

let index: Index | null = null;
let dirty = false;
let watcher: FSWatcher | null = null;
let watchedRoot = '';
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let sweepTimer: ReturnType<typeof setInterval> | null = null;
const timing = { debounceMs: 2000, sweepMs: 5 * 60_000 };

const ARTICLES = new Set(['el', 'la', 'los', 'las', 'lo', 'un', 'una', 'unos', 'unas', 'mi', 'mis', 'tu', 'tus', 'su', 'sus', 'del', 'al', 'de']);

/** Clave de búsqueda: sin mayúsculas ni tildes, guiones como espacios, sin signos y sin artículos delante */
export function aliasKey(s: string): string {
	const words = fold(s)
		.replace(/\.(md|markdown|txt)$/, '')
		.replace(/[-_/]+/g, ' ')
		.replace(/[^\p{L}\p{N} ]+/gu, ' ')
		.split(/\s+/)
		.filter(Boolean);
	while (words.length > 1 && ARTICLES.has(words[0])) words.shift();
	return words.join(' ');
}

const str = (v: string | string[] | undefined) => (Array.isArray(v) ? (v[0] ?? '') : (v ?? '')).trim() || null;
const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => x.trim()).filter(Boolean);
const isDate = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

/** Huella de wiki/: rutas, fechas y tamaños (para saber si hay que rehacer el índice) */
function wikiStamp(): string {
	return allEntries()
		.filter((e) => e.rel.startsWith('wiki/'))
		.map((e) => `${e.rel}:${e.mtime}:${e.size}`)
		.join('|');
}

function buildIndex(): Index {
	const entries = allEntries().filter((e) => e.rel.startsWith('wiki/'));
	const notes: IndexNote[] = [];
	const byKey = new Map<string, Set<string>>();
	const byPath = new Map<string, IndexNote>();
	const add = (k: string, path: string) => {
		if (!k) return;
		if (!byKey.has(k)) byKey.set(k, new Set());
		byKey.get(k)!.add(path);
	};
	for (const e of entries) {
		if (e.private) continue;
		const fm = e.fm;
		const n: IndexNote = {
			path: e.rel,
			tipo: str(fm.tipo),
			estado: str(fm.estado),
			area: list(fm.area).map((a) => fold(a)),
			plazo: isDate(str(fm.plazo)),
			aliases: e.aliases,
			actualizado: isDate(str(fm.actualizado)),
			titulo: e.title || baseName(e.rel)
		};
		notes.push(n);
		byPath.set(n.path, n);
		add(aliasKey(baseName(e.rel)), e.rel);
		for (const a of e.aliases) add(aliasKey(a), e.rel);
		if (e.title) add(aliasKey(e.title), e.rel);
	}
	return { notes, byKey, byPath, stamp: entries.map((e) => `${e.rel}:${e.mtime}:${e.size}`).join('|'), builtAt: Date.now() };
}

/** Vigila wiki/ para rehacer el índice cuando cambie algo (una sola vez por raíz) */
function ensureWatch() {
	const root = rootDir();
	if (watcher && watchedRoot === root) return;
	watcher?.close();
	watcher = null;
	watchedRoot = root;
	try {
		const wiki = vaultPath('wiki', { mustExist: true });
		watcher = watch(wiki, { recursive: true }, () => {
			if (debounceTimer) clearTimeout(debounceTimer);
			debounceTimer = setTimeout(() => (dirty = true), timing.debounceMs);
			debounceTimer.unref?.();
		});
		watcher.on('error', () => {
			watcher?.close();
			watcher = null;
			dirty = true;
		});
		watcher.unref?.();
	} catch {
		watcher = null; // sin aviso: queda el repaso periódico
	}
	if (!sweepTimer) {
		sweepTimer = setInterval(() => {
			if (index && lectorReady() && wikiStamp() !== index.stamp) dirty = true;
		}, timing.sweepMs);
		sweepTimer.unref?.();
	}
}

/** El índice al día (se rehace si ha cambiado algo o si hace más del repaso que no se mira) */
function getIndex(): Index {
	if (!lectorReady()) return { notes: [], byKey: new Map(), byPath: new Map(), stamp: '', builtAt: Date.now() };
	ensureWatch();
	let cur = index;
	if (!cur || dirty || Date.now() - cur.builtAt > timing.sweepMs) {
		const stale = !cur || dirty || wikiStamp() !== cur.stamp;
		dirty = false;
		if (stale || !cur) cur = index = buildIndex();
		else cur.builtAt = Date.now();
	}
	return cur;
}

/** Las notas de wiki/ (nunca las privadas) con sus propiedades */
export function indexNotes(): IndexNote[] {
	return getIndex().notes;
}

/** Una nota del índice por su ruta */
export function indexNote(path: string): IndexNote | null {
	return getIndex().byPath.get(path) ?? null;
}

export type AliasHit = { path: string; how: 'exacto' | 'prefijo' } | { ambiguous: string[] } | null;

/**
 * De un nombre («Camps», «el TFG», «la uni», «Migración CRM») a su nota: por nombre de archivo,
 * alias o título, sin mayúsculas, tildes ni artículos. Si no hay exacta, por principio de palabra
 * (4 letras o más) SOLO si lleva a una única nota. Si hay más de una, no adivina: `ambiguous`.
 */
export function findByAlias(term: string): AliasHit {
	const k = aliasKey(term);
	if (!k) return null;
	const idx = getIndex();
	const exact = idx.byKey.get(k);
	if (exact?.size === 1) return { path: [...exact][0], how: 'exacto' };
	if (exact && exact.size > 1) return { ambiguous: [...exact].sort() };
	if (k.length < 4 || k.includes(' ')) return null;
	const paths = new Set<string>();
	for (const [key, ps] of idx.byKey) if (key.split(' ').some((w) => w.startsWith(k))) for (const p of ps) paths.add(p);
	if (paths.size === 1) return { path: [...paths][0], how: 'prefijo' };
	return paths.size > 1 ? { ambiguous: [...paths].sort() } : null;
}

/** Palabras que nunca cuentan como nombre de algo (para no cargar notas por «como» o «proyecto») */
const STOP = new Set(
	'que como cuando donde quien cual para pero porque sobre entre hasta desde hacia tengo tiene tienes hay esta este esto estos estas eso esos esas aqui alli algo nada todo todos todas cosa cosas hoy manana ayer semana proyecto proyectos nota notas dime dame hazme puedes quiero sabes recuerdas algun alguna ahora luego bien vale gracias favor tambien mucho poco mas menos'.split(
		' '
	)
);

/**
 * Notas que se nombran en un texto (una pregunta): por nombre, alias o título exactos, con frases de
 * hasta 4 palabras (la más larga gana), y por principio de palabra (5 letras o más) solo si lleva a
 * una única nota. `tipos`: solo esos tipos. Lo ambiguo no se carga.
 */
export function mentionedNotes(text: string, opts: { tipos?: string[]; max?: number } = {}): IndexNote[] {
	const idx = getIndex();
	const words = aliasKey(` ${text} `).split(' ').filter(Boolean);
	const found = new Map<string, IndexNote>();
	const ok = (p: string) => {
		const n = idx.byPath.get(p);
		return n && (!opts.tipos || (n.tipo && opts.tipos.includes(n.tipo))) ? n : null;
	};
	const used = new Array(words.length).fill(false);
	for (let len = 4; len >= 1; len--) {
		for (let i = 0; i + len <= words.length; i++) {
			if (used.slice(i, i + len).some(Boolean)) continue;
			const phrase = words.slice(i, i + len).join(' ');
			if (len === 1 && (STOP.has(phrase) || ARTICLES.has(phrase) || phrase.length < 2)) continue;
			const hit = idx.byKey.get(phrase);
			if (hit?.size === 1) {
				const n = ok([...hit][0]);
				if (n) {
					found.set(n.path, n);
					for (let j = i; j < i + len; j++) used[j] = true;
				}
			}
		}
	}
	// Por principio de palabra, solo palabras sueltas largas y si la coincidencia es única
	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		if (used[i] || w.length < 5 || STOP.has(w)) continue;
		const r = findByAlias(w);
		if (r && 'path' in r) {
			const n = ok(r.path);
			if (n) found.set(n.path, n);
		}
	}
	return [...found.values()].slice(0, opts.max ?? 3);
}

// ---- Consultas por propiedades (sin leer los .base: del índice) ----------------------------------

/** Hoy en Madrid (AAAA-MM-DD) */
function todayMadrid(now = new Date()): string {
	return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Días de `from` a `to` (fechas AAAA-MM-DD, sin horas ni cambios de hora) */
export function daysBetween(from: string, to: string): number {
	const t = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
	return Math.round((t(to) - t(from)) / 86_400_000);
}

/** «quedan 3 días», «queda 1 día», «es hoy», «vence mañana», «se pasó hace 2 días» */
export function quedan(dias: number): string {
	if (dias === 0) return 'es hoy';
	if (dias === 1) return 'vence mañana';
	if (dias > 1) return `quedan ${dias} días`;
	return dias === -1 ? 'se pasó ayer' : `se pasó hace ${-dias} días`;
}

const CLOSED = new Set(['terminado', 'descartado']);

/** Proyectos del wiki con `estado: activo` */
export function proyectosActivos(): IndexNote[] {
	return indexNotes()
		.filter((n) => n.tipo === 'proyecto' && fold(n.estado ?? '') === 'activo')
		.sort((a, b) => (a.plazo ?? '9999').localeCompare(b.plazo ?? '9999') || a.titulo.localeCompare(b.titulo, 'es'));
}

/** Lo de un área (uni, trabajo, freelance, personal, homelab, cerebro), opcionalmente de un tipo; sin lo cerrado salvo `todo` */
export function porArea(area: string, opts: { tipo?: string; todo?: boolean } = {}): IndexNote[] {
	const a = fold(area);
	return indexNotes()
		.filter((n) => n.area.includes(a) && (!opts.tipo || n.tipo === opts.tipo) && (opts.todo || !CLOSED.has(fold(n.estado ?? ''))))
		.sort((x, y) => (x.tipo ?? '').localeCompare(y.tipo ?? '') || x.titulo.localeCompare(y.titulo, 'es'));
}

export type Plazo = IndexNote & { plazo: string; dias: number; quedan: string };

/**
 * Plazos (propiedad `plazo`) de los próximos `dias` días, y los que se pasaron en los últimos
 * `pasados` días, de lo que no está terminado ni descartado. Con «quedan N días» ya calculado.
 */
export function plazosProximos(dias = 14, opts: { pasados?: number; hoy?: string } = {}): Plazo[] {
	const hoy = opts.hoy ?? todayMadrid();
	const out: Plazo[] = [];
	for (const n of indexNotes()) {
		if (!n.plazo || CLOSED.has(fold(n.estado ?? ''))) continue;
		const d = daysBetween(hoy, n.plazo);
		if (d > dias || d < -(opts.pasados ?? 0)) continue;
		out.push({ ...n, plazo: n.plazo, dias: d, quedan: quedan(d) });
	}
	return out.sort((a, b) => a.plazo.localeCompare(b.plazo) || a.titulo.localeCompare(b.titulo, 'es'));
}

/** Para los tests: vaciar la caché y el índice, y acortar las esperas */
export function _resetLector(t: Partial<typeof timing> = {}) {
	cache.clear();
	realRoot = null;
	index = null;
	dirty = false;
	watcher?.close();
	watcher = null;
	watchedRoot = '';
	if (sweepTimer) clearInterval(sweepTimer);
	sweepTimer = null;
	Object.assign(timing, t);
}
