// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Impresora de tickets de la mesa: Home Assistant tiene un script que imprime
// (titulo, cabecera, mensaje, tareas, qr, origen, forzar). Aquí se arma cada ticket
// con lo del dashboard y se manda con script.turn_on, que no espera a que salga
// el papel: la cola y los reintentos los lleva el propio script.
import { feature } from './features';
import { config, integrations } from './config';
import { cached } from './cache';
import * as ha from './integrations/homeassistant';
import { todoLists, type TodoItem } from './reminders';
import * as google from './integrations/google';
import { getSummary } from './summary';
import { habitViews } from './habits';
import { AREA_LABEL, getProject, listItems, listProjects } from './projects';
import { addDays, DAY_NAMES, DAY_SHORT, hhmm, localParts, longDate, shortDate, weekdayOf } from '#lib/time.ts';

export type Ticket = {
	titulo?: string;
	cabecera?: string;
	mensaje?: string;
	tareas?: string[];
	qr?: string;
	origen?: string;
	forzar?: boolean;
};

export const TICKET_KINDS = ['dia', 'resumen', 'tareas', 'habitos', 'proyectos', 'semana', 'proyecto'] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export type PrinterStatus = {
	available: boolean;
	silent: boolean | null;
	script: string;
	message?: string;
};

const scriptName = () => config.ticketScript.replace(/^script\./, '');

/** ¿Está el script en HA? (y si el modo silencio está puesto) */
export async function printerStatus(): Promise<PrinterStatus> {
	const script = config.ticketScript;
	if (!integrations.ha() || !feature('impresora'))
		return {
			available: false,
			silent: null,
			script,
			message: 'Configura HA_URL y HA_TOKEN'
		};
	return cached('printer:status', 30_000, async () => {
		const [s, silence] = await Promise.all([ha.stateOf(script), config.ticketSilence ? ha.stateOf(config.ticketSilence) : null]);
		if (!s)
			return {
				available: false,
				silent: null,
				script,
				message: `No encuentro ${script} en Home Assistant`
			};
		return {
			available: true,
			silent: silence ? silence.state === 'on' : null,
			script
		};
	}).catch((e) => ({
		available: false,
		silent: null,
		script,
		message: e instanceof Error ? e.message : String(e)
	}));
}

export const printerEnabled = async () => (await printerStatus()).available;

export async function setSilence(on: boolean) {
	if (!config.ticketSilence) throw new Error('Falta TICKET_SILENCE');
	await ha.callService('input_boolean', on ? 'turn_on' : 'turn_off', {
		entity_id: config.ticketSilence
	});
}

// ---- Limpieza ---------------------------------------------------------------
// El papel no entiende Markdown ni emojis raros: texto plano y con tope (es un ticket, no un folio)
const plain = (s: unknown, max: number) =>
	String(s ?? '')
		.replace(/\*\*(.+?)\*\*/g, '$1')
		.replace(/[*_`#>]/g, '')
		.replace(/\r/g, '')
		.replace(/[ \t]+/g, ' ')
		.replace(/\n{3,}/g, '\n\n')
		.trim()
		.slice(0, max);

export function cleanTicket(t: Ticket): Ticket {
	const out: Ticket = { origen: plain(t.origen || 'dashboard', 30) };
	const titulo = plain(t.titulo, 80);
	const cabecera = plain(t.cabecera, 30);
	const mensaje = plain(t.mensaje, 1500);
	const tareas = (t.tareas ?? [])
		.map((x) => plain(x, 120).replace(/\n/g, ' '))
		.filter(Boolean)
		.slice(0, 40);
	const qr = String(t.qr ?? '')
		.trim()
		.slice(0, 300);
	if (titulo) out.titulo = titulo;
	if (cabecera) out.cabecera = cabecera;
	if (mensaje) out.mensaje = mensaje;
	if (tareas.length) out.tareas = tareas;
	if (qr) out.qr = qr;
	if (t.forzar) out.forzar = true;
	return out;
}

export async function printTicket(t: Ticket): Promise<Ticket> {
	const ticket = cleanTicket(t);
	if (!ticket.mensaje && !ticket.tareas) throw new Error('El ticket está vacío: pon un mensaje o alguna tarea');
	if (!integrations.ha()) throw new Error('Home Assistant no está configurado');
	await ha.callService('script', 'turn_on', {
		entity_id: `script.${scriptName()}`,
		variables: ticket
	});
	return ticket;
}

// ---- Tickets hechos con lo del dashboard -------------------------------------
const dayEvents = (events: google.CalEvent[], day: string) => events.filter((e) => (e.allDay ? e.start <= day && day < e.end : localParts(new Date(e.start)).date === day));

const eventLine = (e: google.CalEvent) => {
	if (!e.allDay) return `${hhmm(new Date(e.start))} ${e.title}`;
	const last = addDays(e.end, -1);
	return `Todo el día · ${e.title}${last > e.start ? ` (hasta el ${DAY_SHORT[weekdayOf(last)]} ${Number(last.slice(8))})` : ''}`;
};

async function events(from: string, to: string): Promise<google.CalEvent[] | null> {
	if (!integrations.google() || !google.isConnected()) return null;
	return google.listEvents(from, to);
}

function pendingTodos(listId?: string) {
	const lists = todoLists();
	const pick = listId ? lists.filter((l) => l.entityId === listId) : lists;
	if (listId && !pick.length) throw new Error('Esa lista no existe');
	const items = pick
		.flatMap((l) => l.items)
		.filter((i) => i.status === 'needs_action')
		.sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
	return { name: listId ? pick[0].name : 'Recordatorios', items };
}

const todoLine = (i: TodoItem) => {
	if (!i.due) return i.summary;
	const day = i.due.slice(0, 10);
	const time = i.due.length > 10 ? ` ${i.due.slice(11, 16)}` : '';
	return `${i.summary} · ${day === localParts().date ? 'hoy' : shortDate(day)}${time}`;
};

const habitLabel = (h: ReturnType<typeof habitViews>[number]) => {
	if (h.weekly) return `${h.name} (${h.weekDone} de ${h.weekly} esta semana)`;
	if (h.kind === 'bool' || !h.goal) return h.name;
	const unit = h.unit || (h.kind === 'time' ? 'min' : '');
	return `${h.name} (${h.goal}${unit ? ' ' + unit : ''})`;
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export async function buildTicket(kind: TicketKind, opts: { list?: string; project?: number } = {}): Promise<Ticket> {
	const today = localParts().date;
	switch (kind) {
		case 'dia': {
			const evs = await events(today, today).catch((e) => (console.warn('[impresora] calendario:', e instanceof Error ? e.message : e), undefined));
			const agenda = evs === undefined ? 'No he podido leer el calendario' : evs === null ? 'Calendario sin conectar' : dayEvents(evs, today).map(eventLine).join('\n') || 'Sin eventos hoy';
			const due = pendingTodos().items.filter((i) => i.due && i.due.slice(0, 10) <= today).map(todoLine);
			const habits = habitViews()
				.filter((h) => h.scheduledToday && !h.doneToday)
				.map((h) => `Hábito: ${habitLabel(h)}`);
			return {
				titulo: cap(longDate(today)),
				cabecera: 'hoy',
				mensaje: agenda,
				tareas: [...due, ...habits]
			};
		}
		case 'resumen': {
			const s = await getSummary();
			if (!s) throw new Error('Todavía no hay resumen del día');
			return { titulo: 'Resumen del día', cabecera: 'claude', mensaje: s.text };
		}
		case 'tareas': {
			const t = pendingTodos(opts.list);
			if (!t.items.length)
				return {
					titulo: t.name,
					cabecera: 'pendientes',
					mensaje: 'Nada pendiente. A disfrutar.'
				};
			return {
				titulo: t.name,
				cabecera: 'pendientes',
				tareas: t.items.slice(0, 40).map(todoLine)
			};
		}
		case 'habitos': {
			const hs = habitViews().filter((h) => h.scheduledToday);
			const todo = hs.filter((h) => !h.doneToday);
			const streaks = hs
				.filter((h) => h.streak >= 3)
				.map((h) => `${h.name}: ${h.streak} ${h.weekly ? 'semanas' : 'días'}`)
				.join('\n');
			if (!hs.length)
				return {
					titulo: 'Hábitos de hoy',
					cabecera: 'hábitos',
					mensaje: 'Hoy no toca ninguno.'
				};
			if (!todo.length)
				return {
					titulo: 'Hábitos de hoy',
					cabecera: 'hábitos',
					mensaje: `Todo hecho hoy.${streaks ? '\n\nRachas:\n' + streaks : ''}`
				};
			return {
				titulo: 'Hábitos de hoy',
				cabecera: 'hábitos',
				mensaje: streaks ? `Rachas en juego:\n${streaks}` : undefined,
				tareas: todo.map(habitLabel)
			};
		}
		case 'proyectos': {
			const ps = listProjects().filter((p) => p.status === 'progress');
			if (!ps.length)
				return {
					titulo: 'Proyectos en marcha',
					cabecera: 'proyectos',
					mensaje: 'No hay ninguno en progreso.'
				};
			return {
				titulo: 'Proyectos en marcha',
				cabecera: 'proyectos',
				tareas: ps.slice(0, 20).map((p) => {
					const next = p.next_due ? `${p.next_due.text} (${shortDate(p.next_due.date)})` : p.next_step;
					return next ? `${p.title}: ${next}` : p.title;
				})
			};
		}
		case 'proyecto': {
			const p = opts.project ? getProject(opts.project) : null;
			if (!p) throw new Error('Ese proyecto no existe');
			const steps = listItems(p.id).steps.filter((s) => !s.done);
			const lines = [p.next_step ? `Siguiente: ${p.next_step}` : '', p.due_date ? `Entrega: ${shortDate(p.due_date)}` : '', p.steps_total ? `Pasos: ${p.steps_done}/${p.steps_total}` : '']
				.filter(Boolean)
				.join('\n');
			return {
				titulo: p.title,
				cabecera: AREA_LABEL[p.area] ?? 'proyecto',
				mensaje: lines || undefined,
				tareas: steps.slice(0, 30).map((s) => (s.due ? `${s.text} · ${shortDate(s.due)}` : s.text)),
				qr: config.origin && !/localhost|127\.0\.0\.1/.test(config.origin) ? `${config.origin}/proyectos/${p.id}` : undefined
			};
		}
		case 'semana': {
			const end = addDays(today, 6);
			const evs = await events(today, end);
			if (evs === null) throw new Error('Conecta Google Calendar para imprimir la agenda');
			const blocks: string[] = [];
			for (let d = today; d <= end; d = addDays(d, 1)) {
				// lo de varios días sale solo el primero (no gastar papel repitiéndolo)
				const list = dayEvents(evs, d).filter((e) => !e.allDay || e.start >= d || d === today);
				if (!list.length) continue;
				blocks.push(`${DAY_NAMES[weekdayOf(d)].toUpperCase()} ${Number(d.slice(8))}\n${list.map(eventLine).join('\n')}`);
			}
			return {
				titulo: 'Agenda de la semana',
				cabecera: 'calendario',
				mensaje: blocks.join('\n\n') || 'Semana libre: nada en el calendario.'
			};
		}
	}
}
