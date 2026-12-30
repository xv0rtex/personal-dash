// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Acciones que modifican datos, con registro y "deshacer". Las usa el asistente.
import { OWNER } from '#lib/server/config.ts';
import { randomBytes } from 'node:crypto';
import { db, setSetting } from './db';
import * as google from './integrations/google';
import * as ha from './integrations/homeassistant';
import * as rem from './reminders';
import { getHabit, getLog, setLog } from './habits';
import { addCountdown, removeCountdown } from './countdowns';
import { createTrip, MODE_LABEL, type Mode } from './trips';
import {
	addItem,
	addReminder,
	createProject,
	deleteReminder,
	getReminder,
	restoreReminder,
	type ProjectReminder,
	deleteItem,
	deleteProject,
	getItem,
	listItems,
	getProject,
	rawProject,
	restoreProjectFields,
	STATUS_LABEL,
	updateItem,
	updateProject,
	type ProjectStatus
} from './projects';
import { addNote, deleteNote, getNote, restoreNote, updateNote, type Note } from './memory';
import { appendInbox, cerebroActive, type InboxAgent } from './cerebro';

/** Una línea al inbox del cerebro (no se deshace: el inbox solo crece; se corrige con otra línea) */
function apuntar(i: Record<string, any>) {
	const agent: InboxAgent = i.__agent === 'dashboard' || i.__agent === 'claude' ? i.__agent : 'tars';
	const r = appendInbox(agent, String(i.texto ?? i.text ?? ''));
	return { summary: 'Apuntado en el cerebro', detail: r.line.replace(/^- /, '').slice(0, 160), undo: null, result: `Apuntado en ${r.path}.` };
}
import { callAndSay, callsEnabled, cancelCall, getCall, restoreCall, runDueCalls, scheduleCall } from './calls';
import { localParts, localToDate, shortDate } from '#lib/time.ts';
import { info as fileInfo } from './files';

export type ActionStatus = 'done' | 'pending' | 'cancelled' | 'undone' | 'failed';
export type ActionView = {
	id: string;
	tool: string;
	status: ActionStatus;
	summary: string;
	detail: string | null;
	undoable: boolean;
	destructive: boolean;
};

type Undo = { op: string; args: Record<string, unknown> } | null;
type Exec = { summary: string; detail?: string; undo: Undo; result: string };

// ---- Operaciones de deshacer ---------------------------------------------
const undoOps: Record<string, (a: Record<string, any>) => Promise<void>> = {
	deleteEvent: (a) => google.deleteEvent(a.calendarId, a.id),
	restoreEvent: (a) => google.restoreEvent(a.calendarId, a.raw),
	patchEventRaw: async (a) => {
		// Dejamos el evento exactamente como estaba antes
		const raw = a.raw as { summary?: string; location?: string; description?: string; start: unknown; end: unknown };
		await google.updateEventRaw(a.calendarId, a.id, {
			summary: raw.summary ?? '',
			location: raw.location ?? '',
			description: raw.description ?? '',
			start: raw.start,
			end: raw.end
		});
		// Si se movió de calendario, vuelve al de antes
		if (a.moveBackTo) await google.moveEvent(a.calendarId, a.id, a.moveBackTo);
	},
	removeTodo: async (a) => rem.removeTodo(a.entityId, a.uid),
	setTodoStatus: async (a) => rem.setTodoStatus(a.entityId, a.uid, a.done),
	restoreTodo: async (a) => {
		if (a.summary) rem.renameTodo(a.entityId, a.uid, a.summary);
		if (a.setDue) rem.setTodoDue(a.entityId, a.uid, a.due ?? null);
	},
	addTodo: async (a) => {
		rem.addTodo(a.entityId, a.summary, a.due, a.description, a.uid);
	},
	setRun: async (a) => {
		const { deleteRun, saveRun } = await import('./run');
		if (a.before) saveRun(a.before);
		else deleteRun(a.date);
	},
	restoreRunPlan: async (a) => setSetting('run.plan', a.before),
	setHabitLog: async (a) => setLog(a.habitId, a.date, a.value),
	toggleEntity: async (a) => {
		await ha.toggleEntity(a.entityId);
	},
	removePlan: async (a) => (await import('./week-plan')).removePlan(a.events),
	tarsSettings: async (a) => (await import('./tars')).saveTarsSettings(a),
	removeCountdown: async (a) => {
		removeCountdown(a.id);
	},
	removeProject: async (a) => {
		deleteProject(a.id);
	},
	restoreProjectFields: async (a) => {
		restoreProjectFields(a.id, a.fields);
	},
	restoreFollowup: async (a) => {
		restoreProjectFields(a.id, a.fields);
		if (a.log_id) deleteItem(a.log_id);
	},
	cancelIdea: async (a) => {
		const { cancelIdea } = await import('./taller');
		await cancelIdea(Number(a.id));
	},
	deleteProjectItem: async (a) => {
		deleteItem(a.id);
	},
	removeMedia: async (a) => {
		(await import('./ocio')).deleteMedia(a.id);
	},
	restoreMedia: async (a) => {
		(await import('./ocio')).restoreMedia(a.media);
	},
	removeExperience: async (a) => {
		await (await import('./experiencias')).deleteExperience(a.id);
	},
	setExperience: async (a) => {
		await (await import('./experiencias')).updateExperience(a.id, a.fields);
	},
	removeGift: async (a) => {
		(await import('./gifts')).deleteGift(a.id);
	},
	removeGiftEvent: async (a) => {
		(await import('./gifts')).deleteEvent(a.id);
	},
	restoreGift: async (a) => {
		(await import('./gifts')).restoreGift(a.gift);
	},
	/** Deshacer una fase nueva: se quitan sus pasos nuevos y la fase (y el modo, si cambió) */
	removePhase: async (a) => {
		for (const id of (a.steps ?? []) as number[]) deleteItem(id);
		deleteItem(a.id);
		if (a.mode) restoreProjectFields(a.project_id, { mode: a.mode });
	},
	setPhase: async (a) => {
		updateItem(a.id, { text: a.text, due: a.due });
	},
	setStepDone: async (a) => {
		updateItem(a.id, { done: a.done });
	},
	cancelCall: async (a) => {
		cancelCall(a.id);
	},
	restoreCall: async (a) => {
		restoreCall(a.id);
	},
	deleteNote: async (a) => {
		deleteNote(a.id);
	},
	restoreNote: async (a) => {
		restoreNote(a.note as Note);
	},
	setStepDue: async (a) => {
		updateItem(a.id, { due: a.due ?? null, text: a.text ?? undefined, ...(a.phase_id !== undefined ? { phase_id: a.phase_id } : {}) });
	},
	deleteReminder: async (a) => {
		deleteReminder(a.id);
	},
	restoreReminder: async (a) => {
		restoreReminder(a.reminder as ProjectReminder);
	},
	// Archivos: lo que Claude pisa o borra queda en la papelera de Archivos
	restoreFile: async (a) => {
		const { restore } = await import('./files');
		restore(String(a.id), { replace: a.replace === true });
	},
	trashFile: async (a) => {
		const { trash } = await import('./files');
		trash(String(a.path));
	},
	moveFile: async (a) => {
		const { move } = await import('./files');
		move(String(a.from), String(a.to));
	}
};

const whenFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });

// ---- Ejecutores (lo que puede hacer el asistente) ------------------------
type Executor = {
	destructive: boolean;
	/**
	 * Solo la confirma una persona: la tarjeta del dashboard, el botón de Telegram o la API con token.
	 * Nunca el propio modelo con confirm_action (voz, Mac). Para lo que ejecuta código (el taller).
	 */
	human?: boolean;
	run: (i: Record<string, any>) => Promise<Exec>;
	/** Comprobación antes de dejarla pendiente (para no pedir confirmación de algo imposible) */
	check?: (i: Record<string, any>) => void;
};

/** Teléfono español normal (móvil o fijo, sin 80x/90x). Lanza si no vale. */
export function spanishNumber(raw: unknown): string {
	let n = String(raw ?? '').replace(/[\s\-().]/g, '');
	if (n.startsWith('0034')) n = `+${n.slice(2)}`;
	if (/^[6789]\d{8}$/.test(n)) n = `+34${n}`;
	if (!/^\+34[6789]\d{8}$/.test(n) || /^\+34(80|90)/.test(n)) throw new Error('Solo puedo llamar a móviles y fijos de España (nada de 80x/90x ni internacionales)');
	return n;
}

const fmtWhen = (date: string, start?: string, end?: string) =>
	`${date}${start ? ` · ${start}${end ? `–${end}` : ''}` : ' · todo el día'}`;

export const executors: Record<string, Executor> = {
	create_event: {
		destructive: false,
		run: async (i) => {
			const calendarId = await google.resolveCalendar(i.calendar);
			const r = await google.createEvent({
				title: i.title,
				date: i.date,
				start: i.start,
				end: i.end,
				location: i.location,
				description: i.description,
				calendarId
			});
			return {
				summary: `Evento creado · ${i.title}${i.calendar ? ` (en ${i.calendar})` : ''}`,
				detail: fmtWhen(i.date, i.start, i.end),
				undo: { op: 'deleteEvent', args: r },
				result: `Creado (calendar_id=${r.calendarId}, event_id=${r.id}).`
			};
		}
	},
	save_plan: {
		destructive: false,
		run: async (i) => (await import('./week-plan')).savePlan(i.items, i.aunque_se_pise === true)
	},
	update_event: {
		destructive: false,
		run: async (i) => {
			const from = i.calendar_id;
			// Pasarlo a otro calendario (antes de lo demás; luego se edita allí)
			if (i.move_to_calendar) {
				const to = await google.resolveCalendar(i.move_to_calendar);
				if (to !== (from === 'primary' ? await google.resolveCalendar('primary') : from)) {
					await google.moveEvent(from, i.event_id, to);
					i.calendar_id = to;
				}
			}
			const raw = await google.getEvent(i.calendar_id, i.event_id);
			const date = i.date ?? (raw.start.date ?? raw.start.dateTime!.slice(0, 10));
			const patch: Record<string, unknown> = {};
			if (i.title) patch.summary = i.title;
			if (i.location !== undefined) patch.location = i.location;
			if (i.description !== undefined) patch.description = i.description;
			if (i.date || i.start || i.end) {
				const curStart = raw.start.dateTime ? raw.start.dateTime.slice(11, 16) : undefined;
				const curEnd = raw.end.dateTime ? raw.end.dateTime.slice(11, 16) : undefined;
				await google.updateEvent(i.calendar_id, i.event_id, {
					date,
					start: i.start ?? curStart,
					end: i.end ?? curEnd
				});
			}
			if (Object.keys(patch).length) await google.updateEventRaw(i.calendar_id, i.event_id, patch);
			return {
				summary: `Evento modificado · ${i.title ?? raw.summary ?? ''}`,
				detail: fmtWhen(date, i.start, i.end),
				undo: { op: 'patchEventRaw', args: { calendarId: i.calendar_id, id: i.event_id, raw, moveBackTo: i.calendar_id !== from ? from : undefined } },
				result: i.calendar_id !== from ? `Modificado y movido (ahora calendar_id=${i.calendar_id}).` : 'Modificado.'
			};
		}
	},
	delete_event: {
		destructive: true,
		run: async (i) => {
			const raw = await google.getEvent(i.calendar_id, i.event_id);
			await google.deleteEvent(i.calendar_id, i.event_id);
			return {
				summary: `Evento borrado · ${raw.summary ?? ''}`,
				detail: raw.start.dateTime?.slice(0, 16).replace('T', ' · ') ?? raw.start.date,
				undo: { op: 'restoreEvent', args: { calendarId: i.calendar_id, raw } },
				result: 'Borrado.'
			};
		}
	},
	add_todo: {
		destructive: false,
		run: async (i) => {
			const entityId = i.list_id || rem.defaultList();
			const uid = rem.addTodo(entityId, i.summary, i.due ?? null);
			return {
				summary: `Recordatorio añadido · ${i.summary}`,
				detail: i.due ? `Aviso ${shortDate(String(i.due).slice(0, 10))}${String(i.due).length > 10 ? ` · ${String(i.due).slice(11, 16)}` : ''}` : undefined,
				undo: { op: 'removeTodo', args: { entityId, uid } },
				result: `Añadido a ${entityId}.`
			};
		}
	},
	complete_todo: {
		destructive: false,
		run: async (i) => {
			const done = i.done !== false;
			rem.setTodoStatus(i.list_id, i.uid, done);
			return {
				summary: done ? 'Recordatorio completado' : 'Recordatorio reabierto',
				detail: i.summary ?? undefined,
				undo: { op: 'setTodoStatus', args: { entityId: i.list_id, uid: i.uid, done: !done } },
				result: 'Hecho.'
			};
		}
	},
	update_todo: {
		destructive: false,
		run: async (i) => {
			const item = rem.findTodo(i.list_id, i.uid);
			if (!item) throw new Error('Ese recordatorio ya no existe');
			const changes: string[] = [];
			if (typeof i.summary === 'string' && i.summary.trim() && i.summary.trim() !== item.summary) {
				rem.renameTodo(i.list_id, i.uid, i.summary.trim().slice(0, 200));
				changes.push(`«${i.summary.trim()}»`);
			}
			const touchDue = 'due' in i;
			if (touchDue) {
				const due = typeof i.due === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(i.due) ? i.due : null;
				rem.setTodoDue(i.list_id, i.uid, due);
				changes.push(due ? `aviso ${shortDate(due.slice(0, 10))}${due.length > 10 ? ` · ${due.slice(11, 16)}` : ''}` : 'sin aviso');
			}
			return {
				summary: `Recordatorio · ${i.summary?.trim() || item.summary}`,
				detail: changes.join(' · ') || 'Sin cambios',
				undo: { op: 'restoreTodo', args: { entityId: i.list_id, uid: i.uid, summary: changes.length && i.summary ? item.summary : null, setDue: touchDue, due: item.due } },
				result: 'Actualizado.'
			};
		}
	},
	remove_todo: {
		destructive: true,
		run: async (i) => {
			const item = rem.findTodo(i.list_id, i.uid);
			rem.removeTodo(i.list_id, i.uid);
			return {
				summary: 'Recordatorio eliminado',
				detail: item?.summary,
				undo: item ? { op: 'addTodo', args: { entityId: i.list_id, uid: i.uid, summary: item.summary, due: item.due, description: item.description } } : null,
				result: 'Eliminado.'
			};
		}
	},
	log_run: {
		destructive: false,
		run: async (i) => {
			const { getRun, saveRun } = await import('./run');
			const today = localParts().date;
			const date = i.date ?? today;
			if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) throw new Error('Solo se apuntan carreras de hoy o de antes');
			const n = (v: unknown, max: number) => (Number(v) > 0 && Number(v) <= max ? Math.round(Number(v) * 100) / 100 : null);
			const before = getRun(date) ?? null;
			const feel = ['facil', 'bien', 'dura', 'molestias'].includes(i.feel) ? i.feel : (before?.feel ?? null);
			const r = { date, km: n(i.km, 100) ?? before?.km ?? null, minutes: n(i.minutes, 1000) ?? before?.minutes ?? null, feel };
			saveRun(r);
			return {
				summary: 'Carrera apuntada',
				detail: [r.km ? `${r.km} km` : '', r.minutes ? `${r.minutes} min` : '', date].filter(Boolean).join(' · '),
				undo: { op: 'setRun', args: { date, before } },
				result: 'Apuntada.'
			};
		}
	},
	training_plan: {
		destructive: false,
		run: async (i) => {
			const { planOp } = await import('./run');
			const { before, text } = planOp(String(i.op));
			return { summary: text, detail: undefined, undo: { op: 'restoreRunPlan', args: { before } }, result: text };
		}
	},
	log_habit: {
		destructive: false,
		run: async (i) => {
			const h = getHabit(Number(i.habit_id));
			if (!h) throw new Error('Hábito no encontrado');
			const date = i.date ?? localParts().date;
			const before = getLog(h.id, date);
			const value = i.value === undefined || i.value === null ? (h.kind === 'bool' ? 1 : (h.goal ?? 1)) : Number(i.value);
			setLog(h.id, date, value);
			return {
				summary: value > 0 ? `Hábito marcado · ${h.name}` : `Hábito desmarcado · ${h.name}`,
				detail: h.kind === 'bool' ? date : `${value} ${h.unit ?? ''} · ${date}`,
				undo: { op: 'setHabitLog', args: { habitId: h.id, date, value: before } },
				result: 'Registrado.'
			};
		}
	},
	toggle_home: {
		destructive: false,
		run: async (i) => {
			await ha.toggleEntity(i.entity_id);
			const isScene = /^(scene|script)\./.test(i.entity_id);
			return {
				summary: isScene ? `Escena ejecutada` : `Casa · ${i.name ?? i.entity_id}`,
				detail: i.entity_id,
				undo: isScene ? null : { op: 'toggleEntity', args: { entityId: i.entity_id } },
				result: 'Hecho.'
			};
		}
	},
	disk_power: {
		destructive: true,
		run: async (i) => {
			const { disksEnabled, setDiskPower } = await import('./integrations/disks');
			if (!disksEnabled()) throw new Error('Los discos externos no están configurados (DISKS_URL y DISKS_TOKEN)');
			const d = await setDiskPower(String(i.name ?? ''), i.on === true);
			const what = i.on ? (d.mounted ? 'encendido y montado' : 'sin montar') : d.mounted ? 'sigue montado' : 'apagado (desmontado y en reposo)';
			return { summary: `Disco ${d.label}: ${what}`, detail: d.warning, undo: null, result: `${d.label} ${what}.${d.warning ? ` Ojo: ${d.warning}` : ''}` };
		}
	},
	write_file: {
		destructive: false,
		run: async (i) => {
			const files = await import('./files');
			const rel = files.cleanPath(i.path);
			if (!rel || rel.endsWith('/')) throw new Error('Falta la ruta del archivo (p. ej. Notas/compra.md)');
			const content = typeof i.content === 'string' ? i.content : String(i.content ?? '');
			const mode = i.mode === 'append' ? 'append' : 'replace';
			let before: import('./files').Entry | null = null;
			try {
				before = files.info(rel);
			} catch {
				/* no existe: se crea */
			}
			if (before?.kind === 'dir') throw new Error(`«${rel}» es una carpeta`);
			if (before && !files.editable(before.kind)) throw new Error(`«${rel}» no es un archivo de texto: no lo puedo reescribir`);
			// La versión de antes, a la papelera (para deshacer)
			const old = before ? files.trash(rel, 'reemplazado', true) : null;
			let e: import('./files').Entry;
			try {
				e = files.writeText(rel, content, { mode });
			} catch (err) {
				if (old) files.emptyTrash(old.id);
				throw err;
			}
			const what = !before ? 'Creado' : mode === 'append' ? 'Añadido a' : 'Reescrito';
			return {
				summary: `${what} · ${e.path}`,
				detail: `Dash/${e.path}`,
				undo: old ? { op: 'restoreFile', args: { id: old.id, replace: true } } : { op: 'trashFile', args: { path: e.path } },
				result: `${what} Dash/${e.path}. Lo tiene en Archivos y en su Mac.`
			};
		}
	},
	move_file: {
		destructive: false,
		run: async (i) => {
			const { move, cleanPath } = await import('./files');
			const from = cleanPath(i.from);
			const e = move(from, i.to);
			return { summary: `Movido · ${from} → ${e.path}`, undo: { op: 'moveFile', args: { from: e.path, to: from } }, result: `Ahora está en Dash/${e.path}.` };
		}
	},
	delete_file: {
		destructive: true,
		// Antes de pedir confirmación: que exista
		check: (i) => void fileInfo(i.path),
		run: async (i) => {
			const { trash } = await import('./files');
			const t = trash(i.path);
			return { summary: `Borrado · ${t.path}`, detail: 'En la papelera de Archivos 14 días', undo: { op: 'restoreFile', args: { id: t.id } }, result: `Borrado (está en la papelera de Archivos 14 días).` };
		}
	},
	send_file: {
		destructive: false,
		run: async (i) => {
			const { integrations } = await import('./config');
			if (!integrations.telegram()) throw new Error('Telegram no está configurado');
			const { readBytes } = await import('./files');
			const { sendDocument } = await import('./integrations/telegram');
			const { entry, data } = readBytes(i.path, 50 * 1024 * 1024);
			await sendDocument(new Blob([new Uint8Array(data)], { type: entry.mime }), entry.name, typeof i.caption === 'string' ? i.caption.slice(0, 900) : undefined);
			return { summary: `Por Telegram · ${entry.name}`, undo: null, result: `Mandado por Telegram: ${entry.name}.` };
		}
	},
	say_at_home: {
		destructive: false,
		run: async (i) => {
			const { say, speakerReady } = await import('./speaker');
			if (!speakerReady()) throw new Error('No hay altavoz de casa configurado (Ajustes › Avisos › Altavoz de casa)');
			const r = await say(String(i.text ?? ''), { force: i.force === true });
			if (r === 'quiet') return { summary: 'No dicho: horas de silencio', undo: null, result: 'Ahora es hora de silencio en casa y no lo he dicho. Si aun así quiere, vuelve a llamar con force=true.' };
			return { summary: `Dicho en casa · ${String(i.text).slice(0, 60)}`, undo: null, result: 'Dicho por el altavoz.' };
		}
	},
	print_ticket: {
		destructive: false,
		run: async (i) => {
			const { buildTicket, printerEnabled, printTicket, TICKET_KINDS } = await import('./printer');
			if (!(await printerEnabled())) throw new Error('La impresora de tickets no está disponible en Home Assistant');
			const kind = (TICKET_KINDS as readonly string[]).includes(i.kind) ? i.kind : null;
			const t = kind
				? await buildTicket(kind, { list: i.list || undefined, project: i.project_id ? Number(i.project_id) : undefined })
				: { titulo: i.titulo, cabecera: i.cabecera, mensaje: i.mensaje, tareas: Array.isArray(i.tareas) ? i.tareas.map(String) : undefined, qr: i.qr };
			const sent = await printTicket({ ...t, origen: 'claude' });
			const what = sent.titulo ?? sent.mensaje?.split('\n')[0] ?? 'ticket';
			return { summary: `Impreso · ${what.slice(0, 60)}`, detail: sent.tareas ? `${sent.tareas.length} líneas` : undefined, undo: null, result: 'Enviado a la impresora (sale en unos segundos).' };
		}
	},
	create_trip: {
		destructive: false,
		run: async (i) => {
			const leaving = !i.arrive && !!i.leave;
			if (!i.arrive && !i.leave) throw new Error('Falta la hora: a la que llega (arrive) o a la que sale (leave)');
			const r = await createTrip({
				title: String(i.title),
				destination: String(i.destination),
				date: i.date,
				anchor: leaving ? 'leave' : 'arrive',
				arrive: leaving ? i.leave : i.arrive,
				end: i.end ?? null,
				mode: (['transit', 'drive', 'moto', 'walk'].includes(i.mode) ? i.mode : 'transit') as Mode,
				lead: !leaving && i.lead ? Number(i.lead) : null,
				from: i.from ?? null,
				weekdays: Array.isArray(i.weekdays) ? i.weekdays.map(Number).filter((n: number) => n >= 0 && n <= 6) : undefined
			});
			const rep = Array.isArray(i.weekdays) && i.weekdays.length ? ' · cada semana' : '';
			return {
				summary: `Traslado añadido · ${i.title}`,
				detail: `${i.date} · ${leaving ? `salir a las ${i.leave}` : `llegar ${i.arrive}`} · ${MODE_LABEL[(i.mode as Mode) ?? 'transit'] ?? ''}${!leaving && i.lead ? ` · salir ${i.lead} min antes` : ''}${rep}`,
				undo: { op: 'deleteEvent', args: r },
				result: `Creado (calendar_id=${r.calendarId}, event_id=${r.id}).`
			};
		}
	},
	// El taller ejecuta código (Claude Code con terminal): solo arranca si lo confirmas tú. Así una
	// instrucción colada en un correo, un evento o una web no puede lanzarlo (auditoría C1).
	start_idea: {
		destructive: true,
		human: true,
		run: async (i) => {
			const { startIdea } = await import('./taller');
			const { idea, position } = await startIdea({ title: i.title, brief: i.brief, model: i.model, notify: i.notify, files: i.files });
			const aviso = idea.notify === 'call' ? 'te llamará' : 'te escribirá por Telegram';
			return {
				summary: `Idea al taller · ${idea.title}`,
				detail: `${idea.model === 'opus' ? 'Opus' : 'Sonnet'} · ${aviso} al terminar${position ? ` · ${position} por delante` : ''}`,
				undo: { op: 'cancelIdea', args: { id: idea.id } },
				result: `En marcha (idea_id=${idea.id}, project_id=${idea.project_id}). ${position ? `Hay ${position} trabajo(s) por delante. ` : ''}Al terminar ${aviso}.`
			};
		}
	},
	continue_idea: {
		destructive: true,
		human: true,
		run: async (i) => {
			const { continueIdea } = await import('./taller');
			const { idea, position } = await continueIdea(Number(i.idea_id), { instructions: i.instructions, model: i.model, notify: i.notify, files: i.files });
			const aviso = idea.notify === 'call' ? 'te llamará' : 'te escribirá por Telegram';
			return {
				summary: `Taller · ${idea.title}`,
				detail: `${String(i.instructions ?? '').slice(0, 120)}${position ? ` · ${position} por delante` : ''}`,
				undo: { op: 'cancelIdea', args: { id: idea.id } },
				result: `En marcha${position ? ` (hay ${position} trabajo(s) por delante)` : ''}. Al terminar ${aviso}.`
			};
		}
	},
	send_idea_files: {
		destructive: false,
		run: async (i) => {
			const { sendIdeaFiles } = await import('./taller');
			const msg = await sendIdeaFiles(Number(i.idea_id), { files: i.files, all: i.all });
			return { summary: 'Archivos del taller a Telegram', detail: msg, undo: null, result: msg };
		}
	},
	add_idea_files: {
		destructive: false,
		run: async (i) => {
			const { addIdeaFiles } = await import('./taller');
			const { idea, paths } = await addIdeaFiles(Number(i.idea_id), i.files);
			const names = paths.map((p) => p.replace(/^recibidos\//, '')).join(', ');
			return {
				summary: `Archivos al taller · ${idea.title}`,
				detail: names,
				undo: null,
				result: `Hecho: ${names} en recibidos/ de la idea. Los usará en el siguiente paso (continue_idea).`
			};
		}
	},
	send_to_mac: {
		destructive: false,
		run: async (i) => {
			const { tgFileRefs, readTgFile } = await import('./tgfiles');
			const { sendToMac } = await import('./sync');
			const [f] = tgFileRefs([String(i.file_ref ?? '')]);
			if (!f) throw new Error('No encuentro ese archivo de Telegram (¿tg:N?)');
			const { path } = await sendToMac('telegram', f.name, readTgFile(f));
			return { summary: `Al Mac · ${f.name}`, detail: path, undo: null, result: `Hecho: está en ${path}. Le llegará al Mac en cuanto esté encendido y conectado.` };
		}
	},
	cancel_idea: {
		destructive: false,
		run: async (i) => {
			const { cancelIdea, getIdea } = await import('./taller');
			const msg = await cancelIdea(Number(i.idea_id));
			return { summary: `Taller · ${getIdea(Number(i.idea_id))?.title ?? 'idea'}`, detail: msg, undo: null, result: msg };
		}
	},
	log_project: {
		destructive: false,
		run: async (i) => {
			const pj = getProject(Number(i.project_id));
			if (!pj) throw new Error('Ese proyecto no existe');
			const it = addItem(pj.id, 'log', String(i.text ?? ''));
			return { summary: `Diario · ${pj.title}`, detail: it.text.slice(0, 120), undo: { op: 'deleteProjectItem', args: { id: it.id } }, result: 'Apuntado en el diario.' };
		}
	},
	add_project_step: {
		destructive: false,
		run: async (i) => {
			const pj = getProject(Number(i.project_id));
			if (!pj) throw new Error('Ese proyecto no existe');
			const it = addItem(pj.id, 'step', String(i.text ?? ''), i.due ? String(i.due) : null, i.phase_id ? Number(i.phase_id) : null);
			return {
				summary: `Paso nuevo · ${pj.title}`,
				detail: it.due ? `${it.text} · para el ${shortDate(it.due)}` : it.text,
				undo: { op: 'deleteProjectItem', args: { id: it.id } },
				result: `Añadido (step_id=${it.id}).`
			};
		}
	},
	update_project_step: {
		destructive: false,
		run: async (i) => {
			const it = getItem(Number(i.step_id));
			if (!it || it.kind !== 'step' || it.project_id !== Number(i.project_id)) throw new Error('Ese paso no existe en ese proyecto');
			const changes: { text?: string; due?: string | null; phase_id?: number } = {};
			if (typeof i.text === 'string' && i.text.trim()) changes.text = i.text;
			if (i.due !== undefined) changes.due = i.due ? String(i.due) : null;
			if (i.phase_id) changes.phase_id = Number(i.phase_id);
			const after = updateItem(it.id, changes);
			const pj = getProject(it.project_id)!;
			return {
				summary: `Paso · ${pj.title}`,
				detail: after.due ? `${after.text} · para el ${shortDate(after.due)}` : after.text,
				undo: { op: 'setStepDue', args: { id: it.id, due: it.due, text: it.text, phase_id: it.phase_id } },
				result: 'Actualizado.'
			};
		}
	},
	call_on_my_behalf: {
		// Habla con otra persona en tu nombre: siempre con confirmación
		destructive: true,
		check: (i) => {
			spanishNumber(i.number);
			if (!String(i.goal ?? '').trim()) throw new Error('Falta para qué llamo');
			if (!callsEnabled()) throw new Error('Las llamadas no están configuradas (falta el servidor de voz)');
		},
		run: async (i) => {
			const { startAgentCall } = await import('./agentcalls');
			const c = await startAgentCall({ to: String(i.number), name: i.name ? String(i.name) : null, goal: String(i.goal), info: i.info ? String(i.info) : null, after: i.after ? String(i.after) : null });
			const who = c.name ? `${c.name} (${c.to_number})` : c.to_number;
			return {
				summary: `Llamando a ${who} en tu nombre`,
				detail: c.goal.slice(0, 200),
				undo: null,
				result: `Llamando a ${who}. Cuando cuelgue, ${OWNER} recibirá el resumen${c.after ? ' y haré lo que pidió para después' : ''}.`
			};
		}
	},
	call_and_say: {
		// Llama a otra persona: siempre con confirmación
		destructive: true,
		check: (i) => {
			spanishNumber(i.number);
			if (!String(i.message ?? '').trim()) throw new Error('Falta qué le digo');
			if (!callsEnabled()) throw new Error('Las llamadas no están configuradas (falta el servidor de voz)');
		},
		run: async (i) => {
			const to = await callAndSay(String(i.number ?? ''), String(i.message ?? ''));
			const who = i.name ? `${i.name} (${to})` : to;
			return {
				summary: `Llamando a ${who}`,
				detail: `«${String(i.message ?? '').slice(0, 200)}»`,
				undo: null,
				result: `Llamando a ${who}. Le dirá el recado y colgará; a ${OWNER} le llegará un aviso de si lo ha cogido.`
			};
		}
	},
	add_project_reminder: {
		destructive: false,
		run: async (i) => {
			const pj = getProject(Number(i.project_id));
			if (!pj) throw new Error('Ese proyecto no existe');
			if (!/^\d{4}-\d{2}-\d{2}$/.test(String(i.date ?? '')) || !/^\d{1,2}:\d{2}$/.test(String(i.time ?? ''))) throw new Error('Fecha u hora no válidas');
			const at = localToDate(String(i.date), String(i.time).padStart(5, '0')).getTime();
			const call = i.call === true && callsEnabled();
			const r = addReminder(pj.id, { at, text: i.text ? String(i.text) : null, call, item_id: i.step_id ? Number(i.step_id) : null });
			return {
				summary: `${call ? 'Llamada' : 'Aviso'} · ${pj.title}`,
				detail: `${whenFmt.format(r.at)} · ${r.text}`,
				undo: { op: 'deleteReminder', args: { id: r.id } },
				result: `Aviso puesto (reminder_id=${r.id}).${i.call === true && !call ? ' Las llamadas no están configuradas: será un mensaje.' : ''}`
			};
		}
	},
	delete_project_reminder: {
		destructive: false,
		run: async (i) => {
			const r = getReminder(Number(i.reminder_id));
			if (!r || r.project_id !== Number(i.project_id) || r.status !== 'pending') throw new Error('Ese aviso no existe o ya se envió');
			deleteReminder(r.id);
			const pj = getProject(r.project_id);
			return {
				summary: `Aviso quitado · ${pj?.title ?? ''}`,
				detail: `${whenFmt.format(r.at)} · ${r.text}`,
				undo: { op: 'restoreReminder', args: { reminder: r } },
				result: 'Quitado.'
			};
		}
	},
	check_project_step: {
		destructive: false,
		run: async (i) => {
			const it = getItem(Number(i.step_id));
			if (!it || it.kind !== 'step' || it.project_id !== Number(i.project_id)) throw new Error('Ese paso no existe en ese proyecto');
			const done = i.done !== false;
			updateItem(it.id, { done });
			const pj = getProject(it.project_id)!;
			return {
				summary: done ? `Paso hecho · ${pj.title}` : `Paso desmarcado · ${pj.title}`,
				detail: `${it.text} (${pj.steps_done}/${pj.steps_total})`,
				undo: { op: 'setStepDone', args: { id: it.id, done: it.done } },
				result: `${done ? 'Marcado' : 'Desmarcado'}. Van ${pj.steps_done} de ${pj.steps_total} pasos.`
			};
		}
	},
	schedule_call: {
		destructive: false,
		run: async (i) => {
			if (!callsEnabled()) throw new Error('Las llamadas no están configuradas (falta el servidor de voz)');
			const c = scheduleCall({ date: String(i.date ?? ''), time: String(i.time ?? ''), reason: String(i.reason ?? ''), kind: i.planificar === true ? 'plan' : undefined });
			const soon = c.at - Date.now() < 90_000;
			// «Llámame ahora»: sin esperar al planificador
			if (soon) setTimeout(() => runDueCalls().catch((e) => console.error('[llamadas]', e)), Math.max(0, c.at - Date.now()));
			const when = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(c.at);
			return {
				summary: soon ? 'Te llamo ahora' : `Te llamaré el ${when}`,
				detail: c.reason.slice(0, 120),
				undo: { op: 'cancelCall', args: { id: c.id } },
				result: `Programada (call_id=${c.id}) para el ${when}.`
			};
		}
	},
	cancel_call: {
		destructive: false,
		run: async (i) => {
			const c = getCall(Number(i.call_id));
			cancelCall(Number(i.call_id));
			return {
				summary: 'Llamada cancelada',
				detail: c?.reason.slice(0, 120),
				undo: { op: 'restoreCall', args: { id: Number(i.call_id) } },
				result: 'Cancelada.'
			};
		}
	},
	cerebro_apuntar: {
		destructive: false,
		run: async (i) => apuntar(i)
	},
	remember: {
		destructive: false,
		run: async (i) => {
			// Con el cerebro, remember es un alias de cerebro_apuntar
			if (cerebroActive()) return apuntar(i);
			const n = addNote(String(i.text ?? ''), i.topic ?? 'otros', 'chat');
			return {
				summary: 'Lo recordaré',
				detail: n.text.slice(0, 120),
				undo: { op: 'deleteNote', args: { id: n.id } },
				result: `Guardado en tu memoria (note_id=${n.id}).`
			};
		}
	},
	update_note: {
		destructive: false,
		run: async (i) => {
			if (cerebroActive()) throw new Error('La memoria antigua es de solo lectura: lo que cambie, apúntalo con cerebro_apuntar');
			const before = getNote(Number(i.note_id));
			if (!before) throw new Error('Esa nota no existe');
			const n = updateNote(before.id, { text: String(i.text ?? ''), topic: i.topic }, 'chat');
			return {
				summary: 'Nota corregida',
				detail: n.text.slice(0, 120),
				undo: { op: 'restoreNote', args: { note: before } },
				result: `Nota ${n.id} corregida.`
			};
		}
	},
	forget: {
		destructive: true,
		run: async (i) => {
			if (cerebroActive()) throw new Error('La memoria antigua es de solo lectura y en el cerebro no se borra nada: apunta con cerebro_apuntar que ya no vale');
			const n = getNote(Number(i.note_id));
			if (!n) throw new Error('Esa nota no existe');
			deleteNote(n.id);
			return {
				summary: 'Nota olvidada',
				detail: n.text.slice(0, 120),
				undo: { op: 'restoreNote', args: { note: n } },
				result: 'Borrada de tu memoria.'
			};
		}
	},
	tars_iniciativa: {
		destructive: false,
		run: async (i) => {
			const t = await import('./tars');
			const before = t.tarsSettings();
			const until = String(i.pausa_hasta ?? '');
			if (/^\d{4}-\d{2}-\d{2}$/.test(until)) {
				const at = localToDate(until, '00:00').getTime();
				if (at <= Date.now()) throw new Error('La pausa tiene que acabar otro día');
				t.saveTarsSettings({ pausedUntil: at });
			} else if (/^no$/i.test(until)) t.saveTarsSettings({ pausedUntil: null });
			else if (!i.nivel && !i.preguntas) throw new Error('Falta el nivel, hasta cuándo o si pregunta');
			if (i.nivel) t.saveTarsSettings({ level: i.nivel });
			if (i.preguntas) t.saveTarsSettings({ ask: i.preguntas });
			const s = t.tarsSettings();
			const asks = { no: 'no te pregunta', seguir: 'pregunta por lo que le cuentas', conocer: 'pregunta también para conocerte' }[s.ask];
			const level = { off: 'no te escribe', calm: 'tranquilo', normal: 'normal', pushy: 'insistente' }[s.level];
			const label = i.preguntas ? (i.nivel ? `${level}, ${asks}` : asks) : level;
			return {
				summary: `TARS: ${s.pausedUntil ? `en pausa hasta el ${until || 'día elegido'}` : label}`,
				undo: { op: 'tarsSettings', args: { level: before.level, ask: before.ask, pausedUntil: before.pausedUntil } },
				result: `Guardado: ${s.pausedUntil ? 'en pausa' : label}.`
			};
		}
	},
	add_countdown: {
		destructive: false,
		run: async (i) => {
			const id = addCountdown(i.label, i.date);
			return {
				summary: `Cuenta atrás · ${i.label}`,
				detail: i.date,
				undo: { op: 'removeCountdown', args: { id } },
				result: 'Añadida.'
			};
		}
	},
	add_media: {
		destructive: false,
		run: async (i) => {
			// De una peli o una serie basta el título: lo demás, de TMDB si la encuentra
			const film = i.kind === 'serie' || (i.kind === 'peli' && !(i.author && i.minutes)) ? await (await import('./integrations/tmdb')).completeFilm(i.kind, String(i.title ?? ''), i.author) : null;
			const m = (await import('./ocio')).addMedia({ kind: i.kind, title: film?.title ?? i.title, author: film?.author || i.author, pages: i.pages, minutes: film?.minutes || i.minutes, poster: film?.poster, status: i.status, rating: i.rating });
			const where = m.status === 'done' ? 'terminados' : m.status === 'current' ? (m.kind === 'libro' ? 'lo que lees' : 'lo que ves') : 'pendientes';
			return { summary: `${{ libro: 'Libro apuntado', peli: 'Peli apuntada', serie: 'Serie apuntada' }[m.kind]} · ${where}`, detail: `${m.title}${m.author ? ` · ${m.author}` : ''}`, undo: { op: 'removeMedia', args: { id: m.id } }, result: `Apuntado (media_id=${m.id}): ${m.title}${m.author ? `, de ${m.author}` : ''}${m.minutes ? `, ${m.minutes} min` : ''}.` };
		}
	},
	update_media: {
		destructive: false,
		run: async (i) => {
			const o = await import('./ocio');
			const before = o.getMedia(Number(i.media_id));
			if (!before) throw new Error('Eso no está en la lista');
			const m = o.updateMedia(before.id, { page: i.page, status: i.status, rating: i.rating });
			return { summary: m.status === 'done' ? { libro: 'Libro terminado', peli: 'Peli vista', serie: 'Serie vista' }[m.kind] : m.page !== before.page ? `Página ${m.page}` : 'Cambiado', detail: `${m.title}${m.rating !== null ? ` · un ${m.rating}` : ''}`, undo: { op: 'restoreMedia', args: { media: before } }, result: 'Hecho.' };
		}
	},
	add_experience: {
		destructive: false,
		run: async (i) => {
			const { experience: e, warning } = await (await import('./experiencias')).addExperience({ title: i.title, note: i.note, kind: i.kind, date: i.date, end_date: i.end_date });
			return { summary: `Experiencia apuntada${e.date ? '' : ' · algún día'}`, detail: `${e.title}${e.date ? ` · ${shortDate(e.date)}` : ''}`, undo: { op: 'removeExperience', args: { id: e.id } }, result: `Apuntada (experience_id=${e.id})${e.event_id ? ' y en su calendario' : ''}.${warning ? ` ${warning}.` : ''}` };
		}
	},
	update_experience: {
		destructive: false,
		run: async (i) => {
			const x = await import('./experiencias');
			const before = x.getExperience(Number(i.experience_id));
			if (!before) throw new Error('Esa experiencia no está en la lista');
			const { experience: e, warning } = await x.updateExperience(before.id, { date: i.date, end_date: i.end_date, done_on: i.done_on });
			return {
				summary: e.done_on && !before.done_on ? 'Experiencia hecha' : 'Experiencia cambiada',
				detail: `${e.title}${(e.done_on ?? e.date) ? ` · ${shortDate((e.done_on ?? e.date)!)}` : ''}`,
				undo: { op: 'setExperience', args: { id: e.id, fields: { date: before.date, end_date: before.end_date, done_on: before.done_on } } },
				result: `Hecho.${warning ? ` ${warning}.` : ''}`
			};
		}
	},
	add_gift: {
		destructive: false,
		run: async (i) => {
			const g = await import('./gifts');
			let { title } = i as { title?: string };
			const { price } = i as { price?: number };
			// El enlace se guarda tal cual, SIN abrirlo desde el servidor: si lo propone la IA, abrirlo
			// serviría para mandar datos a una web en la dirección (auditoría C2). La foto y el precio
			// los traes tú con «Traer foto y precio» en la ficha del regalo.
			if (!title && i.link) {
				try {
					title = new URL(String(i.link)).hostname.replace(/^www\./, '');
				} catch {
					/* enlace raro: se queda sin título */
				}
			}
			const image: string | null = null;
			const person = i.person ? (g.findPerson(String(i.person)) ?? g.addPerson({ name: i.person })) : null;
			const gift = g.addGift({ title, link: i.link, image, price, occasion: i.occasion, notes: i.notes, person_id: person?.id ?? null });
			return {
				summary: `Regalo apuntado${person ? ` · ${person.name}` : ''}`,
				detail: `${gift.title}${gift.price != null ? ` · ${gift.price} €` : ''}${gift.occasion ? ` · ${gift.occasion}` : ''}`,
				undo: { op: 'removeGift', args: { id: gift.id } },
				result: `Apuntado (gift_id=${gift.id}).`
			};
		}
	},
	update_gift: {
		destructive: false,
		run: async (i) => {
			const g = await import('./gifts');
			const before = g.getGift(Number(i.gift_id));
			if (!before) throw new Error('Ese regalo no existe');
			const person = i.person ? (g.findPerson(String(i.person)) ?? g.addPerson({ name: i.person })) : null;
			const after = g.updateGift(before.id, {
				...(i.status ? { status: i.status } : {}),
				...(i.title ? { title: i.title } : {}),
				...(i.price !== undefined ? { price: i.price } : {}),
				...(i.occasion !== undefined ? { occasion: i.occasion } : {}),
				...(i.notes !== undefined ? { notes: i.notes } : {}),
				...(person ? { person_id: person.id } : {})
			});
			return {
				summary: `Regalo · ${after.title}`,
				detail: after.status !== before.status ? `${before.status} → ${after.status}` : 'Actualizado',
				undo: { op: 'restoreGift', args: { gift: before } },
				result: 'Hecho.'
			};
		}
	},
	add_gift_date: {
		destructive: false,
		run: async (i) => {
			const g = await import('./gifts');
			const person = i.person ? (g.findPerson(String(i.person)) ?? g.addPerson({ name: i.person })) : null;
			const e = g.addEvent({ name: i.name, date: i.date, yearly: i.yearly !== false, person_id: person?.id ?? null });
			return {
				summary: `Fecha apuntada · ${e.name}`,
				detail: e.date.length === 5 ? `Cada año, el ${e.date.slice(3)}/${e.date.slice(0, 2)}` : e.date,
				undo: { op: 'removeGiftEvent', args: { id: e.id } },
				result: `Apuntada (aparece en Regalos cuando se acerque).`
			};
		}
	},
	add_project_phase: {
		destructive: false,
		run: async (i) => {
			const pj = getProject(Number(i.project_id));
			if (!pj) throw new Error('Ese proyecto no existe');
			// Si era simple, pasa a fases (sus pasos van a una «Fase 1»)
			const wasSimple = pj.mode !== 'phases';
			if (wasSimple) updateProject(pj.id, { mode: 'phases' });
			const fresh = wasSimple && listItems(pj.id).phases.length === 1 && listItems(pj.id).steps.length === 0;
			// Si la «Fase 1» que se acaba de crear está vacía, esta fase la sustituye
			let ph;
			if (fresh) {
				const first = listItems(pj.id).phases[0];
				ph = updateItem(first.id, { text: String(i.title ?? ''), due: i.due ? String(i.due) : null });
			} else ph = addItem(pj.id, 'phase', String(i.title ?? ''), i.due ? String(i.due) : null);
			const steps = (Array.isArray(i.steps) ? i.steps : []).map((t: unknown) => addItem(pj.id, 'step', String(t), null, ph.id).id);
			return {
				summary: `Fase nueva · ${pj.title}`,
				detail: `${ph.text}${ph.due ? ` · para el ${shortDate(ph.due)}` : ''}${steps.length ? ` · ${steps.length} pasos` : ''}`,
				undo: { op: 'removePhase', args: { id: ph.id, project_id: pj.id, steps, mode: wasSimple ? 'simple' : null } },
				result: `Añadida (phase_id=${ph.id}).`
			};
		}
	},
	update_project_phase: {
		destructive: false,
		run: async (i) => {
			const ph = getItem(Number(i.phase_id));
			if (!ph || ph.kind !== 'phase' || ph.project_id !== Number(i.project_id)) throw new Error('Esa fase no existe en ese proyecto');
			const changes: { text?: string; due?: string | null } = {};
			if (typeof i.title === 'string' && i.title.trim()) changes.text = i.title;
			if (i.due !== undefined) changes.due = i.due ? String(i.due) : null;
			const after = updateItem(ph.id, changes);
			const pj = getProject(ph.project_id)!;
			return {
				summary: `Fase · ${pj.title}`,
				detail: after.due ? `${after.text} · para el ${shortDate(after.due)}` : after.text,
				undo: { op: 'setPhase', args: { id: ph.id, text: ph.text, due: ph.due } },
				result: 'Actualizada.'
			};
		}
	},
	add_project: {
		destructive: false,
		run: async (i) => {
			const phases = i.mode === 'phases' && Array.isArray(i.phases) ? (i.phases as { title?: string; due?: string; steps?: string[] }[]) : [];
			const p0 = createProject({
				title: i.title,
				notes: i.notes,
				next_step: i.next_step,
				status: i.status,
				size: i.size,
				tags: i.tags,
				link: i.link,
				area: i.area,
				due_date: i.due_date,
				mode: i.mode === 'phases' ? 'phases' : 'simple'
			});
			for (const ph of phases) {
				if (!String(ph?.title ?? '').trim()) continue;
				const it = addItem(p0.id, 'phase', String(ph.title), ph.due ? String(ph.due) : null);
				for (const st of Array.isArray(ph.steps) ? ph.steps : []) addItem(p0.id, 'step', String(st), null, it.id);
			}
			const p = getProject(p0.id)!;
			return {
				summary: `Proyecto apuntado · ${p.title}`,
				detail: `${p.area === 'uni' ? 'Uni · ' : p.area === 'trabajo' ? 'Trabajo · ' : ''}${STATUS_LABEL[p.status]}${p.mode === 'phases' && p.phases_total ? ` · ${p.phases_total} fases` : ''}${p.due_date ? ` · entrega ${shortDate(p.due_date)}` : ''}`,
				undo: { op: 'removeProject', args: { id: p.id } },
				result: `Creado (project_id=${p.id}).`
			};
		}
	},
	project_followup: {
		destructive: false,
		run: async (i) => {
			const { saveFollowup } = await import('./followups');
			const id = Number(i.project_id);
			const r = await saveFollowup(id, { said: String(i.said ?? ''), until: i.until ? String(i.until) : null, done: i.done === true });
			const { status, done_at, updated_at, ...follow } = r.before;
			return {
				summary: `Seguimiento · ${r.project.title}`,
				detail: i.done === true ? 'Hecho: lo paso a terminados' : `«${String(i.said ?? '').slice(0, 100)}»${r.until ? ` · no insisto hasta el ${shortDate(r.until)}` : ''}`,
				undo: { op: 'restoreFollowup', args: { id, fields: i.done === true ? { ...follow, status, done_at, updated_at } : follow, log_id: r.log_id } },
				result: i.done === true ? 'Apuntado: proyecto terminado.' : `Guardado.${r.until ? ` No se le insistirá hasta el ${r.until}.` : ''}`
			};
		}
	},
	update_project: {
		destructive: false,
		run: async (i) => {
			const id = Number(i.project_id);
			const before = rawProject(id);
			if (!before) throw new Error('Ese proyecto no existe');
			const input: Record<string, unknown> = {};
			for (const k of ['title', 'notes', 'next_step', 'status', 'size', 'tags', 'link', 'area', 'due_date', 'mode']) if (i[k] !== undefined) input[k] = i[k];
			const p = updateProject(id, input);
			const { id: _id, created_at: _c, ...fields } = before;
			return {
				summary: `Proyecto · ${p.title}`,
				detail: input.status ? `→ ${STATUS_LABEL[input.status as ProjectStatus]}` : 'Actualizado',
				undo: { op: 'restoreProjectFields', args: { id, fields } },
				result: 'Actualizado.'
			};
		}
	}
};

// ---- Registro -------------------------------------------------------------
type Row = {
	id: string;
	tool: string;
	input: string;
	status: ActionStatus;
	summary: string;
	undo: string | null;
	result: string | null;
};

const view = (r: Row): ActionView => ({
	id: r.id,
	tool: r.tool,
	status: r.status,
	summary: r.summary,
	detail: r.result,
	undoable: r.status === 'done' && !!r.undo,
	destructive: executors[r.tool]?.destructive ?? false
});

/** ¿Esta herramienta solo la puede confirmar una persona? */
export const needsHuman = (tool: string) => !!executors[tool]?.human;

/** Lo que se va a mandar al taller, para verlo antes de confirmar */
function humanDetail(tool: string, input: Record<string, any>): string | null {
	if (!executors[tool]?.human) return null;
	const what = String(input.brief ?? input.instructions ?? '').replace(/\s+/g, ' ').trim();
	return what ? `Encargo: ${what.slice(0, 400)}${what.length > 400 ? '…' : ''}` : null;
}

export const getAction = (id: string) =>
	db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Row | undefined;

/** Lo último hecho o pendiente (dos días), para «deshaz eso» */
export const recentActions = (limit = 12) =>
	(db.prepare("SELECT * FROM actions WHERE created_at > ? AND status IN ('done', 'pending', 'undone') ORDER BY created_at DESC LIMIT ?").all(Date.now() - 2 * 86_400_000, limit) as (Row & { created_at: number })[]).map((r) => {
		const v = view(r);
		return { id_accion: v.id, que: v.summary, detalle: v.detail, estado: v.status === 'done' ? 'hecho' : v.status === 'pending' ? 'pendiente de confirmar' : 'deshecho', se_puede_deshacer: v.undoable, cuando: new Date(r.created_at).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', dateStyle: 'short', timeStyle: 'short' }) };
	});

/** Ejecuta (o deja pendiente si es destructiva). Devuelve texto para el modelo y la vista. */
/**
 * Ejecuta (o deja pendiente) una acción. `confirm`: aunque no sea destructiva, que quede pendiente
 * de confirmar (en esta conversación entró contenido de terceros: correos, noticias, archivos,
 * internet o un mensaje reenviado; auditoría M2).
 */
export async function runAction(tool: string, input: Record<string, any>, preview: string, opts: { confirm?: boolean } = {}) {
	const ex = executors[tool];
	if (!ex) throw new Error(`Herramienta desconocida: ${tool}`);
	const id = randomBytes(9).toString('base64url');
	if (ex.destructive || opts.confirm) {
		try {
			ex.check?.(input);
		} catch (e) {
			const msg = e instanceof Error ? e.message : String(e);
			db.prepare(
				'INSERT INTO actions (id, tool, input, status, summary, undo, result, created_at) VALUES (?,?,?,?,?,?,?,?)'
			).run(id, tool, JSON.stringify(input), 'failed', `Error · ${preview}`, null, msg.slice(0, 200), Date.now());
			return { view: view(getAction(id)!), forModel: `ERROR: ${msg}` };
		}
		db.prepare(
			'INSERT INTO actions (id, tool, input, status, summary, undo, result, created_at) VALUES (?,?,?,?,?,?,?,?)'
		).run(id, tool, JSON.stringify(input), 'pending', preview, null, humanDetail(tool, input), Date.now());
		return {
			view: view(getAction(id)!),
			forModel: ex.human
				? `PENDIENTE (acción ${id}): NO está hecho. Esto lo tiene que confirmar ${OWNER} en la tarjeta o con el botón de Telegram; tú no puedes confirmarlo.`
				: `PENDIENTE de confirmación del usuario (acción ${id}). NO está hecho todavía: dile que lo confirme en la tarjeta${!ex.destructive ? ' (en esta conversación ha entrado contenido de terceros, así que todo se confirma)' : ''}.`
		};
	}
	try {
		const r = await ex.run(input);
		db.prepare(
			'INSERT INTO actions (id, tool, input, status, summary, undo, result, created_at) VALUES (?,?,?,?,?,?,?,?)'
		).run(id, tool, JSON.stringify(input), 'done', r.summary, r.undo ? JSON.stringify(r.undo) : null, r.detail ?? null, Date.now());
		return { view: view(getAction(id)!), forModel: r.result };
	} catch (e) {
		const msg = e instanceof Error ? e.message : String(e);
		db.prepare(
			'INSERT INTO actions (id, tool, input, status, summary, undo, result, created_at) VALUES (?,?,?,?,?,?,?,?)'
		).run(id, tool, JSON.stringify(input), 'failed', `Error · ${preview}`, null, msg.slice(0, 200), Date.now());
		return { view: view(getAction(id)!), forModel: `ERROR: ${msg}` };
	}
}

/**
 * Confirma una acción pendiente. `by`: quién confirma. Lo que lleva `human` (el taller) solo lo
 * confirma una persona: si lo intenta el modelo (confirm_action por MCP), se niega.
 */
export async function confirmAction(id: string, by: 'persona' | 'modelo' = 'persona'): Promise<ActionView> {
	const row = getAction(id);
	if (!row || row.status !== 'pending') throw new Error('Esta acción ya no está pendiente');
	if (by === 'modelo' && executors[row.tool]?.human)
		throw new Error(`Esta acción solo la puede confirmar ${OWNER} (en la tarjeta del dashboard o con el botón de Telegram), no tú.`);
	const r = await executors[row.tool].run(JSON.parse(row.input));
	db.prepare('UPDATE actions SET status = ?, summary = ?, undo = ?, result = ? WHERE id = ?').run(
		'done',
		r.summary,
		r.undo ? JSON.stringify(r.undo) : null,
		r.detail ?? null,
		id
	);
	return view(getAction(id)!);
}

export function cancelAction(id: string): ActionView {
	const row = getAction(id);
	if (!row || row.status !== 'pending') throw new Error('Esta acción ya no está pendiente');
	db.prepare('UPDATE actions SET status = ? WHERE id = ?').run('cancelled', id);
	return view(getAction(id)!);
}

export async function undoAction(id: string): Promise<ActionView> {
	const row = getAction(id);
	if (!row || row.status !== 'done' || !row.undo) throw new Error('No se puede deshacer');
	const u = JSON.parse(row.undo) as NonNullable<Undo>;
	await undoOps[u.op](u.args);
	db.prepare('UPDATE actions SET status = ? WHERE id = ?').run('undone', id);
	return view(getAction(id)!);
}
