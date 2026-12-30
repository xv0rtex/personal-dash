// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Ayudas de Archivos que sirven en el navegador y en el servidor.
export type Kind = 'dir' | 'image' | 'pdf' | 'video' | 'audio' | 'markdown' | 'text' | 'other';
export type Entry = { name: string; path: string; kind: Kind; size: number; mtime: number; mime: string; items?: number };
export type Trashed = { id: string; path: string; name: string; kind: Kind; size: number; at: number; why: string };

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** La página de una carpeta o un archivo */
export const fileHref = (path: string) => (path ? `/archivos/${enc(path)}` : '/archivos');

/** El archivo tal cual (con la fecha para que la caché sepa cuándo cambia) */
export const rawUrl = (e: Pick<Entry, 'path' | 'mtime'>, download = false) =>
	`/api/files/raw?path=${encodeURIComponent(e.path)}&v=${e.mtime}${download ? '&download=1' : ''}`;

export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (...parts: string[]) => parts.filter(Boolean).join('/').replace(/\/+/g, '/');

/** «../fotos/a.png» visto desde la carpeta dir → «fotos/a.png» (null si sale de Dash) */
export function resolveRel(dir: string, href: string): string | null {
	if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return null;
	let h = href.split('#')[0].split('?')[0];
	try {
		h = decodeURIComponent(h);
	} catch {
		/* tal cual */
	}
	const out = h.startsWith('/') ? [] : dir ? dir.split('/') : [];
	for (const seg of h.split('/')) {
		if (!seg || seg === '.') continue;
		if (seg === '..') {
			if (!out.length) return null;
			out.pop();
		} else out.push(seg);
	}
	return out.join('/');
}

export const KIND_ICON: Record<Kind, string> = {
	dir: 'folder',
	image: 'image',
	pdf: 'file-text',
	video: 'film',
	audio: 'music',
	markdown: 'file-text',
	text: 'file-text',
	other: 'file'
};

export const KIND_LABEL: Record<Kind, string> = {
	dir: 'Carpeta',
	image: 'Imagen',
	pdf: 'PDF',
	video: 'Vídeo',
	audio: 'Audio',
	markdown: 'Markdown',
	text: 'Texto',
	other: 'Archivo'
};

/** Lo que Claude entiende como ruta: «Dash/Notas/compra.md» */
export const claudePath = (path: string) => (path ? `Dash/${path}` : 'Dash');

/** 512 B · 34 KB · 2,4 MB · 1,2 GB */
export function fileSize(n: number): string {
	if (n < 1024) return `${n} B`;
	if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`;
	if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(n < 10 * 1024 ** 2 ? 1 : 0).replace('.', ',')} MB`;
	return `${(n / 1024 ** 3).toFixed(1).replace('.', ',')} GB`;
}

const tz = 'Europe/Madrid';
const dayKey = (ms: number) => new Intl.DateTimeFormat('sv-SE', { timeZone: tz }).format(ms);
const hm = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: tz });
const dm = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: tz });
const dmy = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz });

/** hoy 14:05 · ayer 9:30 · 3 nov · 3 nov 2024 */
export function fileDate(ms: number, now = Date.now()): string {
	const d = dayKey(ms);
	if (d === dayKey(now)) return `hoy ${hm.format(ms)}`;
	if (d === dayKey(now - 86_400_000)) return `ayer ${hm.format(ms)}`;
	return (d.slice(0, 4) === dayKey(now).slice(0, 4) ? dm : dmy).format(ms).replace('.', '');
}
