// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Archivos del chat limpio: los que subes (PDF, imágenes, documentos…) y los que te devuelve
// Claude. Viven en DATA_DIR/chatfiles con un id aleatorio. Se borran solos a los 14 días si
// ya no están en ninguna conversación del historial.
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config';
import { referencedFiles } from './chats';

export type ChatFile = { id: string; name: string; type: string; size: number; at: number; by: 'user' | 'claude' };

/** Lo que cabe en una subida (también es el BODY_SIZE_LIMIT del contenedor) */
export const MAX_CHAT_FILE = 20 * 1024 * 1024;
const KEEP_DAYS = 14;

const dir = () => join(config.dataDir, 'chatfiles');
const ID = /^[a-f0-9]{24}$/;

const TYPES: Record<string, string> = {
	pdf: 'application/pdf',
	png: 'image/png',
	jpg: 'image/jpeg',
	jpeg: 'image/jpeg',
	gif: 'image/gif',
	webp: 'image/webp',
	svg: 'image/svg+xml',
	heic: 'image/heic',
	txt: 'text/plain; charset=utf-8',
	md: 'text/markdown; charset=utf-8',
	csv: 'text/csv; charset=utf-8',
	json: 'application/json',
	html: 'text/html; charset=utf-8',
	xml: 'application/xml',
	zip: 'application/zip',
	docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
	pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
	mp3: 'audio/mpeg',
	mp4: 'video/mp4'
};
export const typeOf = (name: string) => TYPES[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** Nombre de archivo sin rutas ni caracteres raros (lo que verá Claude en archivos/) */
export function cleanName(raw: string): string {
	const base = raw.split(/[\\/]/).pop() ?? '';
	const s = base
		.normalize('NFC')
		.replace(/[\u0000-\u001f<>:"|?*]/g, '')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^\.+/, '');
	if (!s) return 'archivo';
	if (s.length <= 120) return s;
	const dot = s.lastIndexOf('.');
	const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : '';
	return s.slice(0, 120 - ext.length) + ext;
}

export function saveChatFile(name: string, data: Buffer, by: ChatFile['by'], type?: string): ChatFile {
	if (data.length > MAX_CHAT_FILE) throw new Error(`«${name}» pasa de ${MAX_CHAT_FILE / 1024 / 1024} MB`);
	mkdirSync(dir(), { recursive: true });
	const clean = cleanName(name);
	const meta: ChatFile = {
		id: randomBytes(12).toString('hex'),
		name: clean,
		type: type && type !== 'application/octet-stream' ? type.slice(0, 120) : typeOf(clean),
		size: data.length,
		at: Date.now(),
		by
	};
	writeFileSync(join(dir(), `${meta.id}.bin`), data);
	writeFileSync(join(dir(), `${meta.id}.json`), JSON.stringify(meta));
	return meta;
}

export function chatFile(id: string): ChatFile | null {
	if (!ID.test(id)) return null;
	try {
		return JSON.parse(readFileSync(join(dir(), `${id}.json`), 'utf8')) as ChatFile;
	} catch {
		return null;
	}
}

export function chatFilePath(id: string): string | null {
	if (!ID.test(id)) return null;
	const p = join(dir(), `${id}.bin`);
	return existsSync(p) ? p : null;
}

export function readChatFile(id: string): { meta: ChatFile; data: Buffer } | null {
	const meta = chatFile(id);
	const p = chatFilePath(id);
	if (!meta || !p) return null;
	return { meta, data: readFileSync(p) };
}

/** Borra los de hace más de 14 días que no estén en el historial (lo llama el planificador una vez al día) */
let lastClean = 0;
export function cleanChatFiles() {
	if (Date.now() - lastClean < 6 * 3_600_000) return;
	lastClean = Date.now();
	if (!existsSync(dir())) return;
	const limit = Date.now() - KEEP_DAYS * 86_400_000;
	// Los que siguen en una conversación del historial se quedan mientras exista
	const keep = referencedFiles();
	let n = 0;
	for (const f of readdirSync(dir())) {
		const p = join(dir(), f);
		if (keep.has(f.replace(/\.(bin|json)$/, ''))) continue;
		try {
			if (statSync(p).mtimeMs < limit) {
				unlinkSync(p);
				n++;
			}
		} catch {
			/* ya no estaba */
		}
	}
	if (n) console.log(`[chat] borrados ${Math.ceil(n / 2)} archivos del chat de hace más de ${KEEP_DAYS} días`);
}
