// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que se puede hacer con un archivo o una carpeta (lo comparten la lista y el visor).
import { goto, invalidateAll } from '$app/navigation';
import { api } from '#lib/api.ts';
import { ui } from '#lib/ui.svelte.ts';
import { baseName, claudePath, fileHref, joinPath, parentOf, type Entry, type Trashed } from '#lib/files.ts';
import type { PromptSpec } from './Prompt.svelte';

type Ask = (p: PromptSpec) => void;

const stem = (name: string) => {
	const i = name.lastIndexOf('.');
	return i > 0 ? i : name.length;
};

export function renameSpec(e: Entry, after?: (to: Entry) => void): PromptSpec {
	return {
		title: e.kind === 'dir' ? 'Renombrar carpeta' : 'Renombrar',
		label: 'Nombre',
		value: e.name,
		select: [0, e.kind === 'dir' ? e.name.length : stem(e.name)],
		ok: 'Renombrar',
		run: async (name) => {
			const r = await api<{ entry: Entry }>('/api/files', { body: { op: 'move', from: e.path, to: joinPath(parentOf(e.path), name) } });
			after ? after(r.entry) : await invalidateAll();
		}
	};
}

export function moveSpec(items: Entry[], after?: (dest: string) => void): PromptSpec {
	const from = parentOf(items[0].path);
	return {
		title: items.length === 1 ? `Mover «${items[0].name}»` : `Mover ${items.length} elementos`,
		label: 'A la carpeta (vacío = la raíz de Dash)',
		value: from || '/',
		hint: 'Escribe la ruta dentro de Dash, por ejemplo «Notas/2026». Si no existe, se crea.',
		ok: 'Mover',
		run: async (raw) => {
			const dest = raw.replace(/^\/+|\/+$/g, '').replace(/^Dash(\/|$)/i, '');
			for (const it of items) await api('/api/files', { body: { op: 'move', from: it.path, to: joinPath(dest, it.name) } });
			ui.toast(items.length === 1 ? `Movido a ${claudePath(dest)}` : `${items.length} movidos a ${claudePath(dest)}`);
			after ? after(dest) : await invalidateAll();
		}
	};
}

export function trashSpec(items: Entry[], after?: () => void): PromptSpec {
	const one = items.length === 1 ? items[0] : null;
	return {
		title: one ? `¿Borrar «${one.name}»?` : `¿Borrar ${items.length} elementos?`,
		hint:
			(one?.kind === 'dir' ? 'Con todo lo que tiene dentro. ' : '') +
			'Va a la papelera de Archivos (14 días) y desaparece también de tu Mac. Se puede recuperar.',
		ok: 'Borrar',
		danger: true,
		run: async () => {
			await api('/api/files', { body: { op: 'trash', paths: items.map((i) => i.path) } });
			ui.toast(one ? 'A la papelera' : `${items.length} a la papelera`);
			after ? after() : await invalidateAll();
		}
	};
}

export function newFolderSpec(dir: string): PromptSpec {
	return {
		title: 'Carpeta nueva',
		label: 'Nombre',
		value: '',
		ok: 'Crear',
		run: async (name) => {
			const r = await api<{ entry: Entry }>('/api/files', { body: { op: 'mkdir', path: joinPath(dir, name) } });
			await goto(fileHref(r.entry.path));
		}
	};
}

export function newNoteSpec(dir: string): PromptSpec {
	return {
		title: 'Nota nueva',
		label: 'Nombre',
		value: '',
		hint: 'Se crea en Markdown (.md) en esta carpeta.',
		ok: 'Crear',
		run: async (raw) => {
			const name = /\.[a-z0-9]{1,8}$/i.test(raw) ? raw : `${raw}.md`;
			const title = name.replace(/\.[^.]+$/, '');
			const r = await api<{ entry: Entry }>('/api/files', {
				body: { op: 'write', path: joinPath(dir, name), text: /\.(md|markdown)$/i.test(name) ? `# ${title}\n\n` : '', create: true }
			});
			await goto(fileHref(r.entry.path));
		}
	};
}

export async function copyClaudePath(path: string) {
	try {
		await navigator.clipboard.writeText(claudePath(path));
		ui.toast(`Copiado: ${claudePath(path)}`);
	} catch {
		ui.toast(claudePath(path));
	}
}

export const askClaude = (e: Entry) => ui.ask(`Sobre ${e.kind === 'dir' ? 'la carpeta' : 'el archivo'} ${claudePath(e.path)}: `);

export async function restoreTrashed(t: Trashed) {
	const r = await api<{ entry: Entry }>('/api/files', { body: { op: 'restore', id: t.id } });
	ui.toast(r.entry.path === t.path ? `Recuperado en ${claudePath(parentOf(t.path))}` : `Recuperado como ${baseName(r.entry.path)}`);
	await invalidateAll();
	return r.entry;
}

export type { Ask };
