// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { OWNER } from '#lib/server/config.ts';
// Lo que TARS puede ver de lo que le mandas (fotos, PDF, texto) y cómo se le cuenta.
// Reglas sueltas, con pruebas en attach-rules.test.ts; los archivos, en attachments.ts.
export type Seen = 'imagen' | 'pdf' | 'texto';

const ext = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');
const IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
const TXT = new Set(['txt', 'md', 'csv', 'tsv', 'json', 'xml', 'html', 'ics', 'log', 'yml', 'yaml', 'py', 'js', 'ts', 'sh', 'sql', 'css']);

/** Cómo lo ve Claude, o null si no puede (vídeo, Word, Excel, HEIC…) */
export function seenAs(name: string, mime: string | null): Seen | null {
	const e = ext(name);
	const m = (mime ?? '').split(';')[0].toLowerCase();
	if (IMG.has(e) || /^image\/(png|jpeg|gif|webp)$/.test(m)) return 'imagen';
	if (e === 'pdf' || m === 'application/pdf') return 'pdf';
	if (TXT.has(e) || (m.startsWith('text/') && !e)) return 'texto';
	return null;
}

/** El nombre con que lo encuentra: con la extensión que necesita para abrirlo y sin pisar a otro */
export function nameFor(name: string, kind: Seen, mime: string | null, taken: Set<string>): string {
	let n = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f<>:"|?*[\]]/g, '_').replace(/^\.+/, '').slice(-100) || 'archivo';
	if (kind === 'imagen' && !IMG.has(ext(n))) n += `.${(mime ?? '').split('/')[1]?.replace('jpeg', 'jpg') || 'jpg'}`;
	if (kind === 'pdf' && ext(n) !== 'pdf') n += '.pdf';
	const dot = n.lastIndexOf('.');
	const [base, tail] = dot > 0 ? [n.slice(0, dot), n.slice(dot)] : [n, ''];
	for (let i = 2; taken.has(n.toLowerCase()); i++) n = `${base} (${i})${tail}`;
	taken.add(n.toLowerCase());
	return n;
}

export type NoteFile = { ref: string; name: string; size: string; seen: Seen | null; open?: string; error?: string };

/** Lo que lee en la conversación donde iba el archivo */
export function attachNote(files: NoteFile[]): string {
	return files
		.map((f) => {
			const what = `[${OWNER} te manda «${f.name}» (${f.seen ?? 'archivo'}, ${f.size}), file_ref=${f.ref}. `;
			if (f.error) return `${what}${f.error}]`;
			if (f.open) return `${what}Lo tienes en archivos/${f.open}: míralo con Read antes de contestar.]`;
			return `${what}${f.seen ? 'Si te hace falta volver a verlo, ver_archivo.' : 'Ese tipo de archivo no lo puedes abrir tú.'}]`;
		})
		.join('\n');
}
