// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Subidas de Archivos: a trozos de 8 MB, dos a la vez, y siguen aunque cambies de carpeta.
import { invalidateAll } from '$app/navigation';

const CHUNK = 8 * 1024 * 1024;
const PARALLEL = 2;

export type Upload = {
	key: string;
	name: string;
	dir: string;
	size: number;
	sent: number;
	status: 'queued' | 'uploading' | 'done' | 'error' | 'cancelled';
	error?: string;
	/** Dónde ha quedado (puede llevar «(2)» si ya había uno con ese nombre) */
	path?: string;
};

const hex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');

class Uploads {
	list = $state<Upload[]>([]);
	private files = new Map<string, File>();
	private ctrl = new Map<string, AbortController>();
	private running = 0;
	private refresh: ReturnType<typeof setTimeout> | null = null;

	get active() {
		return this.list.filter((u) => u.status === 'queued' || u.status === 'uploading');
	}
	get progress() {
		const a = this.list.filter((u) => u.status !== 'cancelled');
		const total = a.reduce((s, u) => s + u.size, 0);
		return total ? a.reduce((s, u) => s + (u.status === 'done' ? u.size : u.sent), 0) / total : 1;
	}

	add(items: { file: File; dir: string }[]) {
		for (const { file, dir } of items) {
			const key = hex(12);
			this.files.set(key, file);
			this.list.push({ key, name: file.name, dir, size: file.size, sent: 0, status: 'queued' });
		}
		this.pump();
	}

	cancel(key: string) {
		const u = this.list.find((x) => x.key === key);
		if (!u || u.status === 'done') return;
		this.ctrl.get(key)?.abort();
		if (u.status === 'uploading') fetch(`/api/files/upload?dir=${encodeURIComponent(u.dir)}&id=${key}`, { method: 'DELETE' }).catch(() => {});
		u.status = 'cancelled';
		this.files.delete(key);
	}

	retry(key: string) {
		const u = this.list.find((x) => x.key === key);
		if (!u || u.status !== 'error' || !this.files.has(key)) return;
		u.status = 'queued';
		u.sent = 0;
		u.error = undefined;
		this.pump();
	}

	clear() {
		this.list = this.list.filter((u) => u.status === 'queued' || u.status === 'uploading');
	}

	private pump() {
		while (this.running < PARALLEL) {
			const next = this.list.find((u) => u.status === 'queued');
			if (!next) break;
			this.running++;
			next.status = 'uploading';
			this.send(next).finally(() => {
				this.running--;
				this.pump();
			});
		}
	}

	private async send(u: Upload) {
		const file = this.files.get(u.key);
		if (!file) return;
		const ctrl = new AbortController();
		this.ctrl.set(u.key, ctrl);
		let offset = 0;
		let fails = 0;
		try {
			do {
				const part = file.slice(offset, offset + CHUNK);
				const q = new URLSearchParams({ dir: u.dir, name: u.name, id: u.key, offset: String(offset), total: String(file.size) });
				let res: Response;
				try {
					res = await fetch(`/api/files/upload?${q}`, { method: 'POST', body: part, headers: { 'content-type': 'application/octet-stream' }, signal: ctrl.signal });
				} catch (e) {
					if (ctrl.signal.aborted) return;
					// Se ha cortado la red: reintenta el mismo trozo unas veces
					if (++fails > 4) throw e;
					await new Promise((r) => setTimeout(r, 1500 * fails));
					continue;
				}
				const data = await res.json().catch(() => null);
				if (res.status === 409 && typeof data?.expected === 'number' && offset > 0) {
					// El servidor tiene otra cosa: seguimos desde donde dice
					offset = data.expected;
					continue;
				}
				if (res.status === 401) {
					location.href = '/login';
					return;
				}
				if (!res.ok) throw new Error(data?.message ?? `Error ${res.status}`);
				fails = 0;
				offset += part.size;
				u.sent = offset;
				if (data?.done) {
					u.status = 'done';
					u.path = data.entry?.path;
					break;
				}
			} while (offset <= file.size);
		} catch (e) {
			if (ctrl.signal.aborted) return;
			u.status = 'error';
			u.error = e instanceof Error ? e.message : String(e);
		} finally {
			this.ctrl.delete(u.key);
			if (u.status === 'done') this.files.delete(u.key);
			if (this.refresh) clearTimeout(this.refresh);
			this.refresh = setTimeout(() => invalidateAll(), 400);
		}
	}
}

export const uploads = new Uploads();

/** Lo que se ha soltado encima (archivos y carpetas enteras, con sus subcarpetas) */
export async function droppedFiles(dt: DataTransfer, dir: string): Promise<{ file: File; dir: string }[]> {
	const entries = [...dt.items].map((i) => (i.kind === 'file' ? i.webkitGetAsEntry?.() : null)).filter((x): x is FileSystemEntry => !!x);
	if (!entries.length) return [...dt.files].map((file) => ({ file, dir }));
	const out: { file: File; dir: string }[] = [];
	const walk = async (entry: FileSystemEntry, at: string) => {
		if (entry.isFile) {
			const file = await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no));
			out.push({ file, dir: at });
		} else if (entry.isDirectory) {
			const reader = (entry as FileSystemDirectoryEntry).createReader();
			const sub = at ? `${at}/${entry.name}` : entry.name;
			for (;;) {
				const batch = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no));
				if (!batch.length) break;
				for (const e of batch) await walk(e, sub);
			}
		}
	};
	for (const e of entries) await walk(e, dir);
	// Fuera la basura del Mac
	return out.filter((f) => f.file.name !== '.DS_Store' && !f.file.name.startsWith('._'));
}

/** De un <input type=file webkitdirectory>: cada uno con su subcarpeta */
export function pickedFiles(list: FileList, dir: string): { file: File; dir: string }[] {
	return [...list]
		.filter((f) => f.name !== '.DS_Store' && !f.name.startsWith('._'))
		.map((file) => {
			const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
			const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '';
			return { file, dir: [dir, sub].filter(Boolean).join('/') };
		});
}
