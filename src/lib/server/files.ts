// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Archivos: la carpeta Dash vista desde el navegador (/archivos). Es la misma que se sincroniza
// con tu Mac por Syncthing, así que lo que subas aquí lo tienes en ~/Dash y al revés.
// Se puede navegar, subir (a trozos, para que quepan vídeos grandes), descargar, renombrar,
// mover, borrar (a la papelera, 14 días) y editar Markdown y texto. Claude la usa por rutas
// («Notas/compra.md») con list_files, read_file, write_file…
//
// Todas las rutas son relativas a la carpeta y se comprueban aquí: nada de «..», rutas
// absolutas ni enlaces simbólicos que salgan de ella.
import { randomBytes } from 'node:crypto';
import {
	chmodSync,
	closeSync,
	cpSync,
	existsSync,
	fstatSync,
	lstatSync,
	mkdirSync,
	openSync,
	readdirSync,
	readFileSync,
	readSync,
	realpathSync,
	renameSync,
	rmSync,
	statfsSync,
	statSync,
	writeFileSync,
	writeSync,
	type Stats
} from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { config } from './config';
import { cleanName } from './chatfiles';

export class FileError extends Error {
	constructor(
		public status: number,
		message: string
	) {
		super(message);
	}
}

import type { Entry, Kind } from '#lib/files.ts';
export type { Entry, Kind };

export const root = () => config.filesDir;
export const filesEnabled = () => existsSync(root());

// ---- Tipos ---------------------------------------------------------------------------

const MIME: Record<string, string> = {
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	avif: 'image/avif',
	bmp: 'image/bmp',
	ico: 'image/x-icon',
	svg: 'image/svg+xml',
	heic: 'image/heic',
	pdf: 'application/pdf',
	mp4: 'video/mp4',
	m4v: 'video/mp4',
	webm: 'video/webm',
	mov: 'video/quicktime',
	mkv: 'video/x-matroska',
	mp3: 'audio/mpeg',
	m4a: 'audio/mp4',
	aac: 'audio/aac',
	wav: 'audio/wav',
	ogg: 'audio/ogg',
	opus: 'audio/ogg',
	flac: 'audio/flac',
	md: 'text/markdown; charset=utf-8',
	markdown: 'text/markdown; charset=utf-8',
	txt: 'text/plain; charset=utf-8',
	csv: 'text/csv; charset=utf-8',
	json: 'application/json; charset=utf-8',
	html: 'text/html; charset=utf-8',
	htm: 'text/html; charset=utf-8',
	xml: 'application/xml; charset=utf-8',
	zip: 'application/zip',
	gz: 'application/gzip',
	tar: 'application/x-tar',
	'7z': 'application/x-7z-compressed',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	doc: 'application/msword',
	xls: 'application/vnd.ms-excel',
	ppt: 'application/vnd.ms-powerpoint',
	odt: 'application/vnd.oasis.opendocument.text',
	ods: 'application/vnd.oasis.opendocument.spreadsheet',
	epub: 'application/epub+zip'
};
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'heic']);
const VIDEO = new Set(['mp4', 'm4v', 'webm', 'mov', 'mkv']);
const AUDIO = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'flac']);
const MD = new Set(['md', 'markdown', 'mdx']);
const TEXT = new Set(
	(
		'txt csv tsv json jsonl yml yaml toml ini cfg conf env log xml html htm css scss js mjs cjs ts tsx jsx svelte vue py rb php go rs java kt swift c h cpp hpp cs ' +
		'sh bash zsh fish ps1 bat sql graphql lua r m tex bib srt vtt gitignore dockerfile makefile properties gradle plist'
	).split(' ')
);

const extOf = (name: string) => {
	const i = name.lastIndexOf('.');
	return i > 0 ? name.slice(i + 1).toLowerCase() : name.toLowerCase();
};

export function mimeOf(name: string): string {
	const e = extOf(name);
	return MIME[e] ?? (TEXT.has(e) ? 'text/plain; charset=utf-8' : 'application/octet-stream');
}

/** ¿Parece texto? (para los que no tienen una extensión conocida) */
function looksText(abs: string, size: number): boolean {
	if (size === 0) return true;
	if (size > 4 * 1024 * 1024) return false;
	const fd = openSync(abs, 'r');
	try {
		const buf = Buffer.alloc(Math.min(size, 8192));
		readSync(fd, buf, 0, buf.length, 0);
		if (buf.includes(0)) return false;
		// Que casi todo sea imprimible o UTF-8
		const s = buf.toString('utf8');
		const bad = (s.match(/�/g) ?? []).length;
		return bad < s.length / 100 + 2;
	} finally {
		closeSync(fd);
	}
}

function kindOf(name: string, st: Stats, abs: string): Kind {
	if (st.isDirectory()) return 'dir';
	const e = extOf(name);
	if (IMAGE.has(e)) return 'image';
	if (e === 'pdf') return 'pdf';
	if (VIDEO.has(e)) return 'video';
	if (AUDIO.has(e)) return 'audio';
	if (MD.has(e)) return 'markdown';
	if (TEXT.has(e)) return 'text';
	if (MIME[e]) return 'other';
	try {
		return looksText(abs, st.size) ? 'text' : 'other';
	} catch {
		return 'other';
	}
}

export const editable = (k: Kind) => k === 'markdown' || k === 'text';

// ---- Rutas ---------------------------------------------------------------------------

/** Lo de Syncthing y del sistema: nunca se enseña ni se toca */
const INTERNAL = /^(\.stfolder|\.stignore|\.stversions|\.DS_Store|\.syncthing\..*\.tmp|~syncthing~.*\.tmp|\._.*)$/;
const isInternal = (name: string) => INTERNAL.test(name);
const isHidden = (name: string) => name.startsWith('.');

/**
 * «Dash/Notas/x.md», «/Notas/x.md», «~/Dash/Notas/x.md» o «Notas/x.md» → «Notas/x.md».
 * Lanza si intenta salir de la carpeta.
 */
export function cleanPath(raw: unknown): string {
	let p = String(raw ?? '')
		.normalize('NFC')
		.replace(/\\/g, '/')
		.trim();
	if (p.includes('\0')) throw new FileError(400, 'Ruta no válida');
	p = p.replace(/^~\//, '').replace(/^\/+/, '');
	// Quien tenga la carpeta en el Mac dirá «Dash/…»; dentro del contenedor es /sync/…
	p = p.replace(/^(sync|Dash)(\/|$)/i, '');
	const parts: string[] = [];
	for (const seg of p.split('/')) {
		if (!seg || seg === '.') continue;
		if (seg === '..') throw new FileError(400, 'La ruta no puede salir de la carpeta');
		parts.push(seg);
	}
	const out = parts.join('/');
	if (out.length > 1000) throw new FileError(400, 'Ruta demasiado larga');
	return out;
}

/** Ruta absoluta de algo de la carpeta (exista o no), comprobando los enlaces simbólicos. */
function abs(rel: string): string {
	const base = realpathSync(root());
	const target = join(base, rel);
	// Lo que ya exista del camino no puede llevar fuera de la carpeta
	let probe = target;
	while (!existsSync(probe) && probe !== base) probe = dirname(probe);
	const real = realpathSync(probe);
	if (real !== base && !real.startsWith(base + sep)) throw new FileError(403, 'Eso está fuera de la carpeta');
	if (rel.split('/').some(isInternal)) throw new FileError(403, 'Eso es de Syncthing: no se toca');
	return target;
}

function need(rel: string): { a: string; st: Stats } {
	if (!filesEnabled()) throw new FileError(503, `No encuentro la carpeta de archivos (${root()})`);
	const a = abs(rel);
	if (!existsSync(a)) throw new FileError(404, `No existe «${rel || 'Dash'}»`);
	return { a, st: statSync(a) };
}

const relOf = (a: string) => relative(realpathSync(root()), a).split(sep).join('/');

// Syncthing (y Claude en el taller) corren con otro usuario: tienen que poder escribir lo que
// dejemos aquí. En la carpeta compartida todo es del grupo de Syncthing (1001, con setgid), así que
// basta con el grupo: 664 y 2775. Solo si algo no es de ese grupo se queda como antes (666/777),
// para no romper la sincronización (auditoría B3).
const SHARED_GID = Number(process.env.SYNC_GID ?? 1001);
function share(a: string, dir = false) {
	try {
		const shared = statSync(a).gid === SHARED_GID;
		chmodSync(a, shared ? (dir ? 0o2775 : 0o664) : dir ? 0o777 : 0o666);
	} catch {
		/* no es nuestro */
	}
}

function mkdirs(a: string) {
	const base = realpathSync(root());
	const missing: string[] = [];
	for (let d = a; !existsSync(d) && d !== base; d = dirname(d)) missing.unshift(d);
	for (const d of missing) {
		mkdirSync(d);
		share(d, true);
	}
}

function entry(a: string, name: string, st: Stats): Entry {
	const kind = kindOf(name, st, a);
	let items: number | undefined;
	if (kind === 'dir') {
		try {
			items = readdirSync(a).filter((n) => !isInternal(n) && !isHidden(n)).length;
		} catch {
			items = 0;
		}
	}
	return { name, path: relOf(a), kind, size: kind === 'dir' ? 0 : st.size, mtime: Math.round(st.mtimeMs), mime: kind === 'dir' ? '' : mimeOf(name), items };
}

export function info(raw: unknown): Entry {
	const rel = cleanPath(raw);
	const { a, st } = need(rel);
	return rel ? entry(a, posix.basename(rel), st) : { ...entry(a, 'Dash', st), path: '' };
}

// ---- Leer ----------------------------------------------------------------------------

const byName = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

function _list(raw: unknown, opts: { hidden?: boolean } = {}): { dir: Entry; entries: Entry[] } {
	const rel = cleanPath(raw);
	const { a, st } = need(rel);
	if (!st.isDirectory()) throw new FileError(400, `«${rel}» es un archivo, no una carpeta`);
	const entries: Entry[] = [];
	for (const name of readdirSync(a)) {
		if (isInternal(name) || (!opts.hidden && isHidden(name))) continue;
		try {
			const p = join(a, name);
			const ls = lstatSync(p);
			// Los enlaces simbólicos solo si apuntan dentro
			if (ls.isSymbolicLink()) {
				const real = realpathSync(p);
				const base = realpathSync(root());
				if (!real.startsWith(base + sep)) continue;
			}
			entries.push(entry(p, name, statSync(p)));
		} catch {
			/* se ha borrado mientras tanto o no se puede leer */
		}
	}
	entries.sort((x, y) => Number(y.kind === 'dir') - Number(x.kind === 'dir') || byName.compare(x.name, y.name));
	return { dir: info(rel), entries };
}

const SKIP_DIRS = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__', '.svelte-kit', '.next', '.cache']);

/** Busca por nombre (sin distinguir mayúsculas ni tildes) en toda la carpeta o bajo una ruta. */
export function search(query: string, under: unknown = '', limit = 100): Entry[] {
	const q = norm(query.trim());
	if (!q) return [];
	const start = cleanPath(under);
	const { a } = need(start);
	const out: Entry[] = [];
	let seen = 0;
	const walk = (dir: string) => {
		let names: string[];
		try {
			names = readdirSync(dir);
		} catch {
			return;
		}
		for (const name of names) {
			if (out.length >= limit || ++seen > 50_000) return;
			if (isInternal(name) || isHidden(name)) continue;
			const p = join(dir, name);
			let st: Stats;
			try {
				st = lstatSync(p);
			} catch {
				continue;
			}
			if (st.isSymbolicLink()) continue;
			if (norm(name).includes(q)) out.push(entry(p, name, st));
			if (st.isDirectory() && !SKIP_DIRS.has(name)) walk(p);
		}
	};
	walk(a);
	return out.sort((x, y) => y.mtime - x.mtime);
}

const norm = (s: string) =>
	s
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase();

/** Lo último que ha cambiado (para Claude: «el archivo que acabo de subir») */
export function recent(limit = 20): Entry[] {
	const all: Entry[] = [];
	let seen = 0;
	const walk = (dir: string, depth: number) => {
		let names: string[];
		try {
			names = readdirSync(dir);
		} catch {
			return;
		}
		for (const name of names) {
			if (++seen > 30_000) return;
			if (isInternal(name) || isHidden(name)) continue;
			const p = join(dir, name);
			try {
				const st = lstatSync(p);
				if (st.isSymbolicLink()) continue;
				if (st.isDirectory()) {
					if (!SKIP_DIRS.has(name) && depth < 8) walk(p, depth + 1);
				} else all.push(entry(p, name, st));
			} catch {
				/* nada */
			}
		}
	};
	if (filesEnabled()) walk(realpathSync(root()), 0);
	return all.sort((x, y) => y.mtime - x.mtime).slice(0, limit);
}

export const MAX_TEXT = 5 * 1024 * 1024;

function _readText(raw: unknown): { entry: Entry; text: string } {
	const rel = cleanPath(raw);
	const { a, st } = need(rel);
	if (st.isDirectory()) throw new FileError(400, `«${rel || 'Dash'}» es una carpeta`);
	const e = entry(a, posix.basename(rel), st);
	if (!editable(e.kind)) throw new FileError(415, `«${e.name}» no es un archivo de texto`);
	if (st.size > MAX_TEXT) throw new FileError(413, `«${e.name}» es demasiado grande para abrirlo como texto`);
	return { entry: e, text: readFileSync(a, 'utf8') };
}

/** Para descargar o enseñar: dónde está y qué es */
export function forStream(raw: unknown): { abs: string; entry: Entry } {
	const rel = cleanPath(raw);
	const { a, st } = need(rel);
	if (st.isDirectory()) throw new FileError(400, `«${rel || 'Dash'}» es una carpeta`);
	return { abs: a, entry: entry(a, posix.basename(rel), st) };
}

export function readBytes(raw: unknown, max = 50 * 1024 * 1024): { entry: Entry; data: Buffer } {
	const { abs: a, entry: e } = forStream(raw);
	if (e.size > max) throw new FileError(413, `«${e.name}» pasa de ${Math.round(max / 1024 / 1024)} MB`);
	return { entry: e, data: readFileSync(a) };
}

// ---- Escribir ------------------------------------------------------------------------

const tmpName = (tag: string) => `.syncthing.dash-${tag}-${randomBytes(6).toString('hex')}.tmp`;

/** Escribe de golpe (Syncthing nunca ve el archivo a medias: ignora sus .syncthing.*.tmp) */
function atomicWrite(a: string, data: string | Buffer) {
	const t = join(dirname(a), tmpName('w'));
	writeFileSync(t, data, { mode: 0o666 });
	share(t);
	renameSync(t, a);
}

/** Nombre libre en esa carpeta: «foto.jpg», «foto (2).jpg»… */
export function freeName(dirAbs: string, name: string): string {
	const dot = name.lastIndexOf('.');
	const base = dot > 0 ? name.slice(0, dot) : name;
	const ext = dot > 0 ? name.slice(dot) : '';
	let n = name;
	for (let i = 2; existsSync(join(dirAbs, n)); i++) n = `${base} (${i})${ext}`;
	return n;
}

function checkName(name: string) {
	if (!name.trim()) throw new FileError(400, 'Falta el nombre');
	const n = cleanName(name);
	if (isInternal(n)) throw new FileError(400, 'Ese nombre lo usa Syncthing');
	return n;
}

/**
 * Guarda un archivo de texto. Con baseMtime (la versión que tenías abierta), si alguien lo ha
 * cambiado mientras (tú en el Mac, Claude…), no lo pisa: 409 y decides tú.
 */
function _writeText(raw: unknown, text: string, opts: { baseMtime?: number | null; mode?: 'replace' | 'append' | 'create' } = {}): Entry {
	const rel = cleanPath(raw);
	if (!rel) throw new FileError(400, 'Falta la ruta del archivo');
	if (!filesEnabled()) throw new FileError(503, `No encuentro la carpeta de archivos (${root()})`);
	const a = abs(rel);
	const name = posix.basename(rel);
	if (cleanName(name) !== name) throw new FileError(400, `«${name}» no vale como nombre de archivo`);
	if (Buffer.byteLength(text) > MAX_TEXT) throw new FileError(413, 'Demasiado texto');
	const exists = existsSync(a);
	if (exists) {
		const st = statSync(a);
		if (st.isDirectory()) throw new FileError(400, `«${rel}» es una carpeta`);
		if (opts.mode === 'create') throw new FileError(409, `Ya existe «${rel}»`);
		if (opts.baseMtime != null && Math.abs(st.mtimeMs - opts.baseMtime) > 1)
			throw new FileError(409, 'Ha cambiado mientras lo tenías abierto (en el Mac o Claude)');
		if (!editable(kindOf(name, st, a))) throw new FileError(415, `«${name}» no es un archivo de texto`);
	} else if (opts.baseMtime != null) throw new FileError(409, 'Lo han borrado mientras lo tenías abierto');
	mkdirs(dirname(a));
	if (exists && opts.mode === 'append') {
		const cur = readFileSync(a, 'utf8');
		atomicWrite(a, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + text);
	} else atomicWrite(a, text);
	return info(rel);
}

function _makeDir(raw: unknown): Entry {
	const rel = cleanPath(raw);
	if (!rel) throw new FileError(400, 'Falta el nombre de la carpeta');
	if (!filesEnabled()) throw new FileError(503, `No encuentro la carpeta de archivos (${root()})`);
	const a = abs(rel);
	if (cleanName(posix.basename(rel)) !== posix.basename(rel)) throw new FileError(400, 'Ese nombre no vale');
	if (existsSync(a)) throw new FileError(409, `Ya existe «${rel}»`);
	mkdirs(a);
	return info(rel);
}

/** Mueve o renombra. Si en el destino ya hay algo, no lo pisa. */
function _move(fromRaw: unknown, toRaw: unknown): Entry {
	const from = cleanPath(fromRaw);
	const to = cleanPath(toRaw);
	if (!from || !to) throw new FileError(400, 'Falta el origen o el destino');
	const { a } = need(from);
	const b = abs(to);
	if (from === to) return info(from);
	if (cleanName(posix.basename(to)) !== posix.basename(to)) throw new FileError(400, `«${posix.basename(to)}» no vale como nombre`);
	if ((to + '/').startsWith(from + '/')) throw new FileError(400, 'No se puede meter una carpeta dentro de sí misma');
	// En macOS «Foto.jpg» y «foto.jpg» son el mismo: deja cambiar solo las mayúsculas
	if (existsSync(b) && from.toLowerCase() !== to.toLowerCase()) throw new FileError(409, `Ya hay algo en «${to}»`);
	mkdirs(dirname(b));
	renameSync(a, b);
	return info(to);
}

// ---- Subidas a trozos ---------------------------------------------------------------
// El navegador manda trozos de 8 MB (cabe en el límite de cada petición y de Cloudflare) a un
// .syncthing.dash-up-<id>.tmp en la carpeta de destino; con el último, se renombra.

const UPLOAD_ID = /^[a-f0-9]{16,32}$/;

function _uploadChunk(o: { dir: unknown; name: unknown; id: string; offset: number; total: number; data: Uint8Array; overwrite?: boolean }): { done: false; received: number } | { done: true; entry: Entry } {
	if (!UPLOAD_ID.test(o.id)) throw new FileError(400, 'Subida no válida');
	const dirRel = cleanPath(o.dir);
	if (!filesEnabled()) throw new FileError(503, `No encuentro la carpeta de archivos (${root()})`);
	const dirAbs = abs(dirRel);
	// Al subir una carpeta entera llegan rutas con subcarpetas que aún no existen
	if (!existsSync(dirAbs)) mkdirs(dirAbs);
	if (!statSync(dirAbs).isDirectory()) throw new FileError(400, 'El destino no es una carpeta');
	const name = checkName(String(o.name ?? ''));
	const max = config.filesMaxUploadMb * 1024 * 1024;
	if (!Number.isFinite(o.total) || o.total < 0) throw new FileError(400, 'Tamaño no válido');
	if (o.total > max) throw new FileError(413, `Pasa del máximo (${config.filesMaxUploadMb} MB, FILES_MAX_UPLOAD_MB)`);
	const tmp = join(dirAbs, `.syncthing.dash-up-${o.id}.tmp`);
	if (o.offset === 0) {
		try {
			const fs = statfsSync(dirAbs);
			if (fs.bavail * fs.bsize < o.total + 50 * 1024 * 1024) throw new FileError(507, 'No queda sitio en el disco para esto');
		} catch (e) {
			if (e instanceof FileError) throw e;
		}
		writeFileSync(tmp, '', { mode: 0o666 });
		share(tmp);
	} else if (!existsSync(tmp)) throw new FileError(409, 'Esa subida ya no existe: empieza otra vez');
	const fd = openSync(tmp, 'r+');
	try {
		const have = fstatSync(fd).size;
		if (have !== o.offset) throw Object.assign(new FileError(409, 'Trozo fuera de orden'), { expected: have });
		if (have + o.data.length > o.total) throw new FileError(400, 'Llegan más datos de los anunciados');
		let off = 0;
		while (off < o.data.length) off += writeSync(fd, o.data, off, o.data.length - off, have + off);
	} finally {
		closeSync(fd);
	}
	const received = o.offset + o.data.length;
	if (received < o.total) return { done: false, received };
	let final = name;
	if (existsSync(join(dirAbs, name))) {
		if (o.overwrite && statSync(join(dirAbs, name)).isFile()) _trash(posix.join(dirRel, name), 'reemplazado');
		else final = freeName(dirAbs, name);
	}
	renameSync(tmp, join(dirAbs, final));
	share(join(dirAbs, final));
	return { done: true, entry: info(posix.join(dirRel, final)) };
}

export function cancelUpload(dir: unknown, id: string) {
	if (!UPLOAD_ID.test(id)) return;
	try {
		rmSync(join(abs(cleanPath(dir)), `.syncthing.dash-up-${id}.tmp`), { force: true });
	} catch {
		/* ya no está */
	}
}

/** Guarda de golpe algo que ya tienes en memoria (Telegram, chat…) */
function _saveBytes(dir: unknown, name: string, data: Buffer): Entry {
	const dirRel = cleanPath(dir);
	if (!filesEnabled()) throw new FileError(503, `No encuentro la carpeta de archivos (${root()})`);
	const dirAbs = abs(dirRel);
	mkdirs(dirAbs);
	const final = freeName(dirAbs, checkName(name));
	atomicWrite(join(dirAbs, final), data);
	return info(posix.join(dirRel, final));
}

// ---- Papelera ------------------------------------------------------------------------
// Lo que borras va a DATA_DIR/papelera (fuera de la carpeta, así no se sincroniza el borrado
// a medias) y se queda 14 días. Desde ahí se puede recuperar.

const TRASH_DAYS = 14;
const trashDir = () => join(config.dataDir, 'papelera');
const TRASH_ID = /^[0-9]{13}-[a-f0-9]{8}$/;

import type { Trashed } from '#lib/files.ts';
export type { Trashed };

function moveAcross(src: string, dst: string) {
	try {
		renameSync(src, dst);
	} catch (e) {
		if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
		// Son volúmenes distintos: copiar y borrar
		cpSync(src, dst, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false });
		rmSync(src, { recursive: true, force: true });
	}
}

function sizeOf(a: string): number {
	const st = lstatSync(a);
	if (!st.isDirectory()) return st.size;
	let n = 0;
	for (const x of readdirSync(a)) n += sizeOf(join(a, x));
	return n;
}

/** A la papelera. why: «borrado» o «reemplazado» (la versión anterior de algo que se ha pisado). */
function _trash(raw: unknown, why: 'borrado' | 'reemplazado' = 'borrado', copy = false): Trashed {
	const rel = cleanPath(raw);
	if (!rel) throw new FileError(400, 'La carpeta entera no se puede borrar');
	const { a, st } = need(rel);
	purgeTrash();
	const id = `${Date.now()}-${randomBytes(4).toString('hex')}`;
	const dir = join(trashDir(), id);
	mkdirSync(dir, { recursive: true });
	const item: Trashed = { id, path: rel, name: posix.basename(rel), kind: kindOf(posix.basename(rel), st, a), size: sizeOf(a), at: Date.now(), why };
	const dest = join(dir, 'item');
	if (copy) cpSync(a, dest, { recursive: true, preserveTimestamps: true });
	else moveAcross(a, dest);
	writeFileSync(join(dir, 'meta.json'), JSON.stringify(item));
	return item;
}

export function trashList(): Trashed[] {
	purgeTrash();
	if (!existsSync(trashDir())) return [];
	const out: Trashed[] = [];
	for (const id of readdirSync(trashDir())) {
		try {
			out.push(JSON.parse(readFileSync(join(trashDir(), id, 'meta.json'), 'utf8')));
		} catch {
			/* a medias */
		}
	}
	return out.sort((a, b) => b.at - a.at);
}

/** Lo devuelve a su sitio (o a otro nombre si ya hay algo ahí). replace: pisa lo que haya (deshacer). */
function _restore(id: string, opts: { replace?: boolean } = {}): Entry {
	if (!TRASH_ID.test(id)) throw new FileError(400, 'No válido');
	const dir = join(trashDir(), id);
	if (!existsSync(join(dir, 'meta.json'))) throw new FileError(404, 'Ya no está en la papelera');
	const item = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8')) as Trashed;
	const rel = cleanPath(item.path);
	let target = abs(rel);
	mkdirs(dirname(target));
	if (existsSync(target)) {
		if (opts.replace && statSync(target).isFile()) rmSync(target, { force: true });
		else target = join(dirname(target), freeName(dirname(target), posix.basename(rel)));
	}
	moveAcross(join(dir, 'item'), target);
	rmSync(dir, { recursive: true, force: true });
	return info(relOf(target));
}

export function emptyTrash(id?: string) {
	if (id) {
		if (!TRASH_ID.test(id)) throw new FileError(400, 'No válido');
		rmSync(join(trashDir(), id), { recursive: true, force: true });
	} else rmSync(trashDir(), { recursive: true, force: true });
}

let purgedAt = 0;
function purgeTrash() {
	if (Date.now() - purgedAt < 3_600_000 || !existsSync(trashDir())) return;
	purgedAt = Date.now();
	const limit = Date.now() - TRASH_DAYS * 86_400_000;
	for (const id of readdirSync(trashDir())) {
		const at = Number(id.split('-')[0]);
		if (Number.isFinite(at) && at < limit) rmSync(join(trashDir(), id), { recursive: true, force: true });
	}
}

// ---- Para Claude ---------------------------------------------------------------------

const human = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);
const when = (ms: number) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(ms);

const KIND_ES: Record<Kind, string> = { dir: 'carpeta', image: 'imagen', pdf: 'PDF', video: 'vídeo', audio: 'audio', markdown: 'markdown', text: 'texto', other: 'archivo' };

export const forClaude = (e: Entry) => ({
	ruta: e.path,
	tipo: KIND_ES[e.kind],
	...(e.kind === 'dir' ? { elementos: e.items } : { tamano: human(e.size) }),
	modificado: when(e.mtime)
});

/** Lo que ve Claude con list_files */
export function listForClaude(input: { path?: unknown; query?: unknown; recent?: unknown }): string {
	if (!filesEnabled()) return `La carpeta de archivos no está disponible (${root()}).`;
	if (input.recent) {
		const r = recent(20);
		return r.length ? JSON.stringify({ lo_ultimo_que_ha_cambiado: r.map(forClaude) }) : 'La carpeta está vacía.';
	}
	if (typeof input.query === 'string' && input.query.trim()) {
		const r = search(input.query, input.path ?? '', 60);
		return r.length ? JSON.stringify({ busqueda: input.query, encontrados: r.map(forClaude) }) : `No hay nada que se llame «${input.query}».`;
	}
	const { dir, entries } = list(input.path ?? '');
	return JSON.stringify({
		carpeta: dir.path || '(raíz de Dash)',
		elementos: entries.slice(0, 300).map(forClaude),
		...(entries.length > 300 ? { y_mas: entries.length - 300 } : {})
	});
}

/** Lo que ve Claude con read_file: el texto, o qué es si no es texto */
export function readForClaude(path: unknown, opts: { from?: unknown; max?: number } = {}): string {
	if (!filesEnabled()) return `La carpeta de archivos no está disponible (${root()}).`;
	const e = info(path);
	if (e.kind === 'dir') return `«${e.path}» es una carpeta: usa list_files.`;
	if (!editable(e.kind))
		return `«${e.path}» es ${KIND_ES[e.kind] === 'archivo' ? 'un archivo binario' : `un ${KIND_ES[e.kind]}`} de ${human(e.size)} (modificado ${when(e.mtime)}). Con read_file no se puede leer (si es una foto o un PDF y tienes ver_archivo, ábrelo con ella): ` +
			'puedes mandárselo por Telegram con send_file, o pasárselo al taller (start_idea/continue_idea con files: ["dash:' + e.path + '"]) para que lo abra allí.';
	const { text } = readText(path);
	const max = opts.max ?? 60_000;
	const from = Math.max(0, Number(opts.from) || 0);
	const part = text.slice(from, from + max);
	const more = from + max < text.length ? `\n\n[… quedan ${text.length - from - max} caracteres: vuelve a llamar con from=${from + max}]` : '';
	return `«${e.path}» (${human(e.size)}, modificado ${when(e.mtime)}):\n\n${part}${more}`;
}

// ---- Permisos ------------------------------------------------------------------------
// Lo que llega del Mac lo escribe Syncthing (otro usuario): si algo no se deja tocar, se dice
// claro qué hacer en vez de «EACCES».

function friendly(e: unknown): unknown {
	const code = (e as NodeJS.ErrnoException)?.code;
	if (code === 'EACCES' || code === 'EPERM')
		return new FileError(403, 'No tengo permiso para tocar eso. Reinicia Syncthing (docker compose up -d syncthing) para que arregle los permisos de la carpeta.');
	if (code === 'ENOSPC') return new FileError(507, 'No queda sitio en el disco');
	if (code === 'ENAMETOOLONG') return new FileError(400, 'El nombre es demasiado largo');
	return e;
}

const guard =
	<A extends unknown[], R>(fn: (...a: A) => R) =>
	(...a: A): R => {
		try {
			return fn(...a);
		} catch (e) {
			throw friendly(e);
		}
	};

export const writeText = guard(_writeText);
export const makeDir = guard(_makeDir);
export const move = guard(_move);
export const uploadChunk = guard(_uploadChunk);
export const saveBytes = guard(_saveBytes);
export const trash = guard(_trash);
export const restore = guard(_restore);
export const list = guard(_list);
export const readText = guard(_readText);
