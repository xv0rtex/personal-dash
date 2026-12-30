// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Fechas de los proyectos en Google Calendar: la entrega de cada proyecto y la fecha de cada
// paso pendiente se copian como eventos de día completo a un calendario que eliges (p. ej.
// «Proyectos»). Se mantiene solo: si cambias una fecha, marcas un paso o terminas un proyecto,
// el evento se cambia o se quita en la siguiente vuelta del planificador (30 s).
// Los de los proyectos del área Uni van al calendario de la uni (si se puede escribir en él).
import { createHash } from 'node:crypto';
import { db, getSetting, setSetting } from './db';
import { config, integrations } from './config';
import { projectDeadlines } from './projects';
import { addDays, localParts } from '#lib/time.ts';

const KEY = 'projects.calendarId';
export const projectCalendarId = () => getSetting(KEY);

type Wanted = { title: string; date: string; description: string; cal: string };
type Row = { key: string; calendar_id: string; event_id: string; hash: string };

const hashOf = (w: Wanted) => createHash('sha1').update(JSON.stringify(w)).digest('hex').slice(0, 16);

/** ¿Los proyectos de la uni van a su calendario? (por defecto sí) */
export const uniToUniCalendar = () => getSetting('projects.uniToUniCal', '1') === '1';
export function setUniToUniCalendar(on: boolean) {
	setSetting('projects.uniToUniCal', on ? '1' : '0');
	pausedUntil = 0;
}

/** El calendario de la uni, si está elegido, se puede escribir en él y está activado; si no, '' */
async function uniTarget(google: typeof import('./integrations/google')): Promise<string> {
	const id = getSetting('uni.calendarId');
	if (!id || !uniToUniCalendar()) return '';
	try {
		return (await google.calendarMeta()).get(id)?.writable ? id : '';
	} catch {
		return '';
	}
}

/** Lo que tendría que haber en los calendarios ahora mismo */
function wanted(projCal: string, uniCal: string): Map<string, Wanted> {
	const today = localParts().date;
	const out = new Map<string, Wanted>();
	// Lo atrasado hasta 60 días se queda (para que se vea que no se hizo); lo terminado se quita
	for (const d of projectDeadlines(addDays(today, -60), addDays(today, 730))) {
		const cal = d.area === 'uni' && uniCal ? uniCal : projCal;
		if (!cal) continue;
		const link = `${config.origin}/proyectos/${d.project_id}`;
		if (d.kind === 'project')
			out.set(`p:${d.project_id}`, { title: `Entrega · ${d.project}`, date: d.date, description: `Fecha de entrega del proyecto «${d.project}».\n${link}`, cal });
		else out.set(`s:${d.item_id}`, { title: `${d.text} · ${d.project}`, date: d.date, description: `Paso del proyecto «${d.project}».\n${link}`, cal });
	}
	return out;
}

/** Ids de los eventos que hemos puesto nosotros (para no leerlos como «de la uni») */
export const ownEventIds = () => new Set((db.prepare('SELECT event_id FROM project_cal_events').all() as { event_id: string }[]).map((r) => r.event_id));

const gone = (e: unknown) => /Google (404|410)/.test(e instanceof Error ? e.message : String(e));

let running = false;
let pausedUntil = 0;

/** Pone al día el calendario. Barata si no ha cambiado nada (no llama a Google). */
export async function syncProjectCalendar(force = false): Promise<{ created: number; updated: number; deleted: number } | null> {
	if (running || (!force && Date.now() < pausedUntil)) return null;
	if (!integrations.google()) return null;
	const google = await import('./integrations/google');
	if (!google.isConnected()) return null;
	const cal = projectCalendarId();
	const uniCal = await uniTarget(google);
	const want = cal || uniCal ? wanted(cal, uniCal) : new Map<string, Wanted>();
	const sig = createHash('sha1').update(cal + '|' + uniCal + JSON.stringify([...want])).digest('hex');
	const rows = db.prepare('SELECT * FROM project_cal_events').all() as Row[];
	if (!force && sig === getSetting('projects.calSig') && rows.every((r) => want.get(r.key)?.cal === r.calendar_id)) return null;

	running = true;
	const n = { created: 0, updated: 0, deleted: 0 };
	try {
		const drop = (r: Row) => db.prepare('DELETE FROM project_cal_events WHERE key = ?').run(r.key);
		const remove = async (r: Row) => {
			try {
				await google.deleteEvent(r.calendar_id, r.event_id);
			} catch (e) {
				if (!gone(e)) throw e;
			}
			drop(r);
			n.deleted++;
		};
		const body = (w: Wanted) => ({
			summary: w.title,
			description: w.description,
			start: { date: w.date },
			end: { date: addDays(w.date, 1) },
			transparency: 'transparent', // no te marca como ocupado
			reminders: { useDefault: false } // los avisos ya los da el dashboard
		});
		const create = async (key: string, w: Wanted) => {
			const id = await google.insertEventRaw(w.cal, body(w));
			db.prepare('INSERT OR REPLACE INTO project_cal_events (key, calendar_id, event_id, hash) VALUES (?,?,?,?)').run(key, w.cal, id, hashOf(w));
			n.created++;
		};

		const byKey = new Map(rows.map((r) => [r.key, r]));
		// Lo que ya no toca (o tiene que ir a otro calendario): fuera
		for (const r of rows) if (want.get(r.key)?.cal !== r.calendar_id) await remove(r);
		for (const [key, w] of want) {
			const r = byKey.get(key);
			if (!r || r.calendar_id !== w.cal) await create(key, w);
			else if (r.hash !== hashOf(w)) {
				try {
					await google.updateEventRaw(w.cal, r.event_id, body(w));
					db.prepare('UPDATE project_cal_events SET hash = ? WHERE key = ?').run(hashOf(w), key);
					n.updated++;
				} catch (e) {
					if (!gone(e)) throw e;
					// Lo borraste a mano en Google: se vuelve a crear
					await create(key, w);
				}
			}
		}
		setSetting('projects.calSig', sig);
		if (n.created + n.updated + n.deleted) console.log(`[proyectos→calendario] ${n.created} nuevas, ${n.updated} cambiadas, ${n.deleted} quitadas`);
		return n;
	} catch (e) {
		// Si Google falla (sin permiso, calendario borrado…), se reintenta en 5 min
		console.error('[proyectos→calendario]', e instanceof Error ? e.message : e);
		pausedUntil = Date.now() + 5 * 60_000;
		setSetting('projects.calError', e instanceof Error ? e.message.slice(0, 300) : String(e));
		throw e;
	} finally {
		running = false;
	}
}

export function setProjectCalendar(id: string) {
	setSetting(KEY, id.trim().slice(0, 300));
	setSetting('projects.calError', '');
	pausedUntil = 0;
}

export function projectCalendarStatus() {
	const count = (db.prepare('SELECT COUNT(*) AS n FROM project_cal_events').get() as { n: number }).n;
	const uni = getSetting('uni.calendarId');
	const inUni = uni ? (db.prepare('SELECT COUNT(*) AS n FROM project_cal_events WHERE calendar_id = ?').get(uni) as { n: number }).n : 0;
	return { calendarId: projectCalendarId(), events: count, inUni, uniToUni: uniToUniCalendar(), error: getSetting('projects.calError') || null };
}
