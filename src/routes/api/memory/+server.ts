// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Memoria del asistente (Ajustes › Memoria): ver, añadir, corregir, borrar y deshacer.
//   POST { text, topic }           añade una nota
//   PUT  { id, text?, topic? }     la corrige
//   DELETE { id }                  la borra
//   POST { undo: changeId }        deshace un cambio del registro
//   DELETE { talk | thread: id }   olvida una conversación o un tema abierto
//   POST { wrong: texto }          con el cerebro: apunta en el inbox que eso ya no vale
//   POST { auto: bool }            revisión automática después de cada conversación
//   POST { reorganize: true }      que Claude ordene lo que hay (temas, duplicados)
import { error, json } from '@sveltejs/kit';
import { OWNER } from '#lib/server/config.ts';
import { body, errMsg } from '#lib/server/http.ts';
import { setSetting } from '#lib/server/db.ts';
import { appendInbox } from '#lib/server/cerebro.ts';
import { inboxLines } from '#lib/server/cerebro-lector.ts';
import { deleteTalk, deleteThread } from '#lib/server/talk.ts';
import { addNote, allNotes, deleteNote, memoryChanges, undoChange, updateNote } from '#lib/server/memory.ts';
import { autoMemoryEnabled, reorganizeMemory } from '#lib/server/memory-review.ts';

const state = () => ({ notes: allNotes(), changes: memoryChanges(40), auto: autoMemoryEnabled() });

export function GET() {
	return json(state());
}

export async function POST({ request }) {
	const b = await body(request);
	try {
		if (typeof b.auto === 'boolean') setSetting('memory.auto', b.auto ? '1' : '0');
		else if (b.undo !== undefined) undoChange(Number(b.undo));
		else if (typeof b.wrong === 'string') {
			const line = inboxLines(200).find((l) => l.text === b.wrong);
			if (!line) throw new Error('Esa línea ya no está');
			appendInbox('dashboard', `Corrige lo apuntado el ${line.when}: ${OWNER} dice que ya no vale «${line.text}»`);
		} else if (b.reorganize === true) {
			const n = await reorganizeMemory();
			return json({ ...state(), changed: n });
		} else addNote(String(b.text ?? ''), b.topic, 'manual');
		return json(state());
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function PUT({ request }) {
	const b = await body(request);
	try {
		updateNote(Number(b.id), { text: typeof b.text === 'string' ? b.text : undefined, topic: b.topic }, 'manual');
		return json(state());
	} catch (e) {
		error(400, errMsg(e));
	}
}

export async function DELETE({ request }) {
	const b = await body(request);
	try {
		if (b.talk !== undefined) deleteTalk(Number(b.talk));
		else if (b.thread !== undefined) deleteThread(Number(b.thread));
		else deleteNote(Number(b.id), 'manual');
		return json(state());
	} catch (e) {
		error(400, errMsg(e));
	}
}
