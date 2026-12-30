// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error } from '@sveltejs/kit';
import { cerebroActive, noteForProject, projectNotes } from '#lib/server/cerebro.ts';
import { conflicts, inboxLines, parseNote, pendingReview, readNote, recentLog, tree } from '#lib/server/cerebro-lector.ts';
import { feature } from '#lib/server/features.ts';
import { listProjects } from '#lib/server/projects.ts';

const maybe = (rel: string) => {
	try {
		return parseNote(readNote(rel, 60_000).text);
	} catch {
		return null;
	}
};

export function load() {
	if (!cerebroActive()) error(404, 'El cerebro no está disponible: pon CEREBRO_HOST_PATH en el .env y enciéndelo en Ajustes › Funciones');
	const notes = projectNotes();
	const projects = feature('proyectos')
		? listProjects()
				.filter((p) => p.status !== 'done')
				.map((p) => {
					const link = noteForProject(p, notes);
					const n = link ? notes.find((x) => x.path === link.path) : null;
					return { id: p.id, title: p.title, status: p.status, area: p.area, done: p.steps_done, total: p.steps_total, next: p.next_step, note: link ? { ...link, title: n?.title ?? link.path, estado: n?.estado ?? null } : null };
				})
		: [];
	return {
		ahora: maybe('wiki/ahora.md'),
		log: recentLog(8),
		revisar: pendingReview(),
		conflicts: conflicts(),
		inbox: inboxLines(20),
		trees: { wiki: tree('wiki'), output: tree('output') },
		projects,
		projectNotes: notes.map((n) => ({ path: n.path, title: n.title }))
	};
}
