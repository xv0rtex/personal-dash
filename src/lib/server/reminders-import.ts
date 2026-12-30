// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Traspaso de los recordatorios que había en Home Assistant. Se hace una sola vez, al actualizar: si HA
// no responde, se reintenta cada minuto. En HA no se borra ni se cambia nada.
import { randomUUID } from 'node:crypto';
import { config, integrations } from './config';
import { db, getSetting, setSetting } from './db';
import { readTodoLists } from './integrations/homeassistant';
import { normDue } from './reminder-rules';

let lastTry = 0;
let running = false;
let problem = '';

/** null: nada que traer. Si no, por qué no se ha podido todavía ('' si aún no se ha intentado). */
export function importPending(): string | null {
	return getSetting('reminders.import') === 'pending' && integrations.ha() ? problem : null;
}

/** Dejar de intentarlo (la lista que falta ya no te interesa) */
export const skipImport = () => setSetting('reminders.import', 'done');

export async function importReminders(now = Date.now()) {
	if (importPending() === null || running || now - lastTry < 55_000) return;
	running = true;
	lastTry = now;
	try {
		const { lists, missing } = await readTodoLists();
		db.transaction(() => {
			for (const [n, l] of lists.entries()) {
				const row = db.prepare('SELECT imported_at FROM reminder_lists WHERE id = ?').get(l.id) as { imported_at: number | null } | undefined;
				// Ya traída: no se vuelve a mirar, o volvería lo que hayas borrado aquí
				if (row?.imported_at) continue;
				db.prepare('INSERT INTO reminder_lists (id, name, position, created_at, imported_at) VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, imported_at = excluded.imported_at').run(l.id, l.name, n, now, now);
				for (const i of l.items) {
					const uid = i.uid || randomUUID();
					const due = normDue(i.due);
					db.prepare('INSERT OR IGNORE INTO reminders (list_id, uid, summary, due, description, created_at, done_at) VALUES (?,?,?,?,?,?,?)').run(l.id, uid, i.summary, due, i.description, now, i.done ? now : null);
					// Lo que ya avisó con la fecha tal como la daba HA no vuelve a avisar
					if (due && due !== i.due && db.prepare('SELECT 1 FROM notifications_sent WHERE key = ?').get(`todo:${l.id}:${uid}:${i.due}`))
						db.prepare('INSERT OR IGNORE INTO notifications_sent (key, sent_at) VALUES (?, ?)').run(`todo:${l.id}:${uid}:${due}`, now);
				}
			}
			// La lista por defecto sigue siendo la misma
			const def = lists.find((l) => l.id === config.haInboxList) ?? lists[0];
			if (def && !getSetting('reminders.default')) setSetting('reminders.default', def.id);
			if (!missing.length) setSetting('reminders.import', 'done');
		})();
		problem = missing.length ? `Home Assistant no da ahora mismo: ${missing.join(', ')}` : '';
		console.log(`[recordatorios] traídas de Home Assistant: ${lists.map((l) => `${l.name} (${l.items.length})`).join(', ') || 'ninguna lista'}${problem ? `. ${problem}` : ''}`);
	} catch (e) {
		const why = e instanceof Error ? e.message : String(e);
		if (why !== problem) console.error('[recordatorios] no se han podido traer de Home Assistant (se reintenta):', why);
		problem = why;
	} finally {
		running = false;
	}
}
