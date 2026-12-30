// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Archivos que le mandas al bot de Telegram (fotos, documentos, vídeos). Se guardan unos días
// en DATA_DIR/telegram y Claude se los puede pasar al taller con su referencia («tg:12»).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { db } from './db';
import { config } from './config';

export type TgFile = { id: number; name: string; mime: string | null; size: number; path: string; caption: string | null; idea_id: number | null; created_at: number };

const KEEP_DAYS = 7;
const dir = () => join(config.dataDir, 'telegram');

/** Nombre de archivo sin rutas ni caracteres raros (lo que llega de Telegram no es de fiar) */
export function safeName(name: string, fallback = 'archivo'): string {
	const clean = name
		.split(/[\\/]/)
		.pop()!
		.replace(/[\x00-\x1f:*?"<>|]/g, '_')
		.replace(/^\.+/, '')
		.trim()
		.slice(-120);
	return clean || fallback;
}

export async function saveTgFile(blob: Blob, name: string, mime: string | null, caption: string | null): Promise<TgFile> {
	cleanupTgFiles();
	mkdirSync(dir(), { recursive: true });
	const clean = safeName(name);
	const now = Date.now();
	const r = db
		.prepare('INSERT INTO tg_files (name, mime, size, path, caption, created_at) VALUES (?,?,?,?,?,?)')
		.run(clean, mime, blob.size, '', caption?.slice(0, 1000) || null, now);
	const id = Number(r.lastInsertRowid);
	const path = join(dir(), `${id}-${clean}`);
	writeFileSync(path, Buffer.from(await blob.arrayBuffer()));
	db.prepare('UPDATE tg_files SET path = ? WHERE id = ?').run(path, id);
	return getTgFile(id)!;
}

export function getTgFile(id: number): TgFile | null {
	return (db.prepare('SELECT * FROM tg_files WHERE id = ?').get(id) as TgFile | undefined) ?? null;
}

export function readTgFile(f: TgFile): Buffer {
	try {
		return readFileSync(f.path);
	} catch {
		throw new Error(`«${f.name}» ya no está guardado (se borran a los ${KEEP_DAYS} días)`);
	}
}

/** Los recibidos en las últimas horas, para que Claude sepa qué le has mandado */
export function recentTgFiles(hours = 48): TgFile[] {
	return db.prepare('SELECT * FROM tg_files WHERE created_at > ? ORDER BY id DESC LIMIT 20').all(Date.now() - hours * 3600_000) as TgFile[];
}

export function markTgFileUsed(id: number, ideaId: number) {
	db.prepare('UPDATE tg_files SET idea_id = ? WHERE id = ?').run(ideaId, id);
}

/** «tg:12», 12 o «12» → 12. Lanza si no existe. */
export function tgFileRefs(v: unknown): TgFile[] {
	const list = Array.isArray(v) ? v : v == null || v === '' ? [] : [v];
	return list.slice(0, 20).map((x) => {
		const id = Number(String(x).replace(/^tg:/i, ''));
		const f = Number.isInteger(id) ? getTgFile(id) : null;
		if (!f) throw new Error(`No encuentro el archivo «${x}» de Telegram`);
		return f;
	});
}

export const tgRef = (f: TgFile) => `tg:${f.id}`;

export const humanSize = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${Math.round(b / 1024)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

function cleanupTgFiles() {
	const old = db.prepare('SELECT * FROM tg_files WHERE created_at < ?').all(Date.now() - KEEP_DAYS * 86400_000) as TgFile[];
	for (const f of old) {
		rmSync(f.path, { force: true });
		db.prepare('DELETE FROM tg_files WHERE id = ?').run(f.id);
	}
}
