// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Los archivos que TARS puede mirar en una conversación: los que le mandas por Telegram («tg:12»), los
// que adjuntas en el chat («chat:…») y los de tu carpeta Dash (su ruta). Se copian a la carpeta de esa
// conversación, donde solo puede leer, y desaparecen con ella.
import { seenAs, type Seen } from './attach-rules';
import { humanSize } from './tgfiles';

export type Attachment = { ref: string; name: string; mime: string | null; bytes: number; size: string; seen: Seen | null; read: () => Buffer };

/** Lo máximo que se le pasa de una vez (por encima, Claude tampoco lo abre) */
export const MAX_SEEN = 20 * 1024 * 1024;

export async function attachment(raw: unknown): Promise<Attachment> {
	const ref = String(raw ?? '').trim();
	const make = (r: string, name: string, mime: string | null, bytes: number, read: () => Buffer): Attachment => ({ ref: r, name, mime, bytes, size: humanSize(bytes), seen: seenAs(name, mime), read });
	if (/^chat:/.test(ref)) {
		const { chatFile, readChatFile } = await import('./chatfiles');
		const f = chatFile(ref.slice(5));
		if (!f) throw new Error('Ese archivo del chat ya no está guardado');
		return make(ref, f.name, f.type, f.size, () => {
			const d = readChatFile(f.id);
			if (!d) throw new Error('Ese archivo del chat ya no está guardado');
			return d.data;
		});
	}
	if (/^tg:\d+$/i.test(ref)) {
		const { getTgFile, readTgFile, tgRef } = await import('./tgfiles');
		const f = getTgFile(Number(ref.slice(3)));
		if (!f) throw new Error('Ese archivo de Telegram ya no está guardado (se borran a los 7 días)');
		return make(tgRef(f), f.name, f.mime, f.size, () => readTgFile(f));
	}
	const path = ref.replace(/^dash:/, '');
	if (!path) throw new Error('Falta el archivo');
	const { info, mimeOf, readBytes } = await import('./files');
	const e = info(path);
	if (e.kind === 'dir') throw new Error('Es una carpeta: mira dentro con list_files');
	return make(`dash:${e.path}`, e.name, mimeOf(e.name), e.size, () => readBytes(path, MAX_SEEN).data);
}
