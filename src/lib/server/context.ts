// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Contexto en texto plano del estado actual, para el resumen y el asistente.
import { trainingLine } from './training';
import { uptime } from '#lib/fmt.ts';
import { feature } from './features';
import { config } from './config';
import type { Dashboard } from './dashboard';
import { MODE_LABEL } from './trips';
import { listProjects } from './projects';
import { servicesContext } from './services';
import { ideasContext } from './taller';
import { deadlinesContext } from './uni';
import { addDays, DAY_NAMES, hhmm, localParts, longDate, weekdayOf } from '#lib/time.ts';

/** Entregas y exámenes de la próxima semana (incluye el calendario de la uni, por eso va aparte y es asíncrono). */
export async function deadlinesBlock(): Promise<string> {
	if (!feature('proyectos')) return '';
	const txt = await deadlinesContext(7);
	return txt ? `Entregas, exámenes y fechas límite (próximos 7 días y lo que se pasó):\n${txt}` : '';
}

/** Del calendario del trabajo (el que se llena subiendo su .ics) */
export const isWorkEvent = (e: { calendarId?: string }) => !!config.pushCalendarId && e.calendarId === config.pushCalendarId;

const t = (iso: string) => (iso.length > 10 ? hhmm(new Date(iso)) : 'todo el día');

/**
 * `news`: titulares (solo el resumen del día; el chat y la voz los piden cuando hacen falta).
 * `work: false`: sin el calendario del trabajo (el del .ics, PUSH_CALENDAR_ID): los resúmenes no lo cuentan.
 * `lab: false`: sin el detalle del homelab y los servidores (lo caído ya va en brief.ts).
 */
export function dashboardContext(d: Dashboard, opts: { news?: boolean; work?: boolean; lab?: boolean } = {}): string {
	const now = localParts();
	const lines: string[] = [];
	lines.push(`Ahora: ${longDate(now.date)} (${now.date}), ${String(now.hour).padStart(2, '0')}:${String(now.minute).padStart(2, '0')} en Madrid.`);

	// Agenda
	const tomorrow = addDays(now.date, 1);
	if (d.agenda.status === 'ok') {
		for (const [label, day] of [['Hoy', now.date], ['Mañana', tomorrow]] as const) {
			const evs = d.agenda.data.filter((e) => e.start.slice(0, 10) === day && (opts.work !== false || !isWorkEvent(e)));
			lines.push(`${label} en el calendario: ${evs.length ? evs.map((e) => `${t(e.start)} ${e.title}${e.location ? ` (${e.location})` : ''}`).join('; ') : 'nada'}.`);
		}
	} else lines.push('Calendario: no disponible.');

	// Desplazamientos
	lines.push(d.travelToday ? 'Hoy hay traslados en el calendario de traslados.' : 'Hoy no hay traslados.');
	if (d.trip.status === 'ok' && d.trip.data) {
		const tr = d.trip.data;
		const when = tr.isToday ? 'hoy' : tr.date === tomorrow ? 'mañana' : `el ${DAY_NAMES[weekdayOf(tr.date)].toLowerCase()} ${tr.date}`;
		lines.push(
			`Próximo desplazamiento (${when}): ` +
				tr.legs
					.map((l) =>
						l.anchor === 'leave'
							? `${l.title}: ${l.from_label} → ${l.to_label} en ${MODE_LABEL[l.mode].toLowerCase()}, sale a las ${l.leave} (hora fijada por él), llegada estimada ${l.arrive_time} (${l.minutes} min${l.source === 'traffic' ? ' con el tráfico previsto a esa hora' : ' estimados'})`
							: `${l.title}: ${l.from_label} → ${l.to_label} en ${MODE_LABEL[l.mode].toLowerCase()}, llegar ${l.arrive_time}, salir ${l.leave} (${l.fixedLead ? `antelación fijada de ${l.fixedLead} min` : `${l.minutes} min${l.source === 'traffic' ? ' con el tráfico previsto a esa hora' : ' estimados'}`})`
					)
					.join('; ') +
				'.'
		);
	}

	// Recordatorios
	if (d.todos.status === 'ok') {
		for (const l of d.todos.data) {
			const open = l.items.filter((i) => i.status === 'needs_action');
			if (open.length)
				lines.push(`Lista «${l.name}» (${l.entityId}): ${open.map((i) => `${i.summary}${i.due ? ` [${i.due.slice(0, 10)}]` : ''}`).join('; ')}.`);
		}
	}

	// Hábitos
	lines.push(
		'Hábitos hoy: ' +
			d.habits
				.filter((h) => h.scheduledToday)
				.map((h) => `${h.name} ${h.doneToday ? 'hecho' : 'pendiente'} (${h.weekly ? `${h.weekDone} de ${h.weekly} esta semana, ${h.streak} semanas seguidas` : `racha ${h.streak}`})`)
				.join('; ') +
			'.'
	);

	// Si ha puesto una carrera hoy en el calendario, manda sobre los días del plan
	const runToday = d.agenda.status === 'ok' ? d.agenda.data.find((e) => e.start.slice(0, 10) === now.date && /^correr\b/i.test(e.title)) : undefined;
	const training = trainingLine(runToday && (runToday.start.length > 10 ? hhmm(new Date(runToday.start)) : ''));
	if (d.train && training) lines.push(training);

	// Tiempo
	if (d.weather.status === 'ok')
		lines.push('Tiempo: ' + d.weather.data.map((w) => `${w.place} ${w.temp}° ${w.label}, máx ${w.max}°, lluvia ${w.rainProb}%`).join('; ') + '.');

	// Homelab
	const lab = opts.lab !== false;
	if (lab && d.homelab.status === 'ok' && d.homelab.data.ipConflicts.length)
		lines.push(`IP repetida en el homelab: ${d.homelab.data.ipConflicts.map((c) => `${c.ip} (${c.guests.join(' y ')})`).join(', ')}`);
	if (lab && d.homelab.status === 'ok') {
		const down = d.homelab.data.guests.down;
		const offNodes = d.homelab.data.nodes.filter((n) => !n.online).map((n) => n.name);
		const t = d.homelab.data.totals;
		const full = d.homelab.data.storage.filter((s) => s.pct >= 85).map((s) => `${s.name} al ${s.pct}%`);
		lines.push(
			`Homelab: ${d.homelab.data.guests.running} de ${d.homelab.data.guests.total} máquinas encendidas (muchas apagadas son a propósito), CPU ${t.cpu}%${d.homelab.data.sensors?.cpu ? ` a ${Math.round(d.homelab.data.sensors.cpu.temp)} °C` : ''}, RAM ${Math.round((t.mem / Math.max(1, t.maxmem)) * 100)}%` +
				(down.length ? `; deberían estar encendidas y están apagadas: ${down.map((g) => g.name).join(', ')}` : '') +
				(full.length ? `; almacenamiento casi lleno: ${full.join(', ')}` : '') +
				(offNodes.length ? `; nodos offline: ${offNodes.join(', ')}` : '') +
				'.'
		);
		const temps = (d.homelab.data.temps ?? []).filter((x) => x.id !== 'cpu');
		if (temps.length)
			lines.push(
				`Temperaturas de los discos del servidor: ${temps.map((x) => `${x.name} ${Math.round(x.temp)} °C${x.level === 'hot' || x.level === 'crit' ? ' (CALIENTE)' : ''}`).join(', ')}.`
			);
		const worn = (d.homelab.data.sensors?.drives ?? []).filter((x) => x.health?.percentage_used != null);
		if (worn.length) lines.push(`Desgaste de los NVMe (100 % = la vida que calcula el fabricante): ${worn.map((x) => `${x.name} ${x.health!.percentage_used} %`).join(', ')}. El histórico está en Casa › Discos.`);
		const disks = d.homelab.data.disks ?? [];
		if (disks.length)
			lines.push(
				`Discos externos del servidor (se encienden y apagan con disk_power): ${disks
					.map((k) => `${k.name}${k.label !== k.name ? ` («${k.label}»)` : ''} ${!k.present ? 'sin conexión' : !k.mounted ? 'apagado' : k.power === 'standby' ? 'montado y en reposo' : 'encendido'}${k.smart?.passed === false ? ', SMART FALLANDO' : ''}`)
					.join('; ')}.`
			);
	}
	// Los otros servidores Linux (Ajustes › Servidores)
	for (const s of (lab && d.servers) || []) {
		const x = s.data;
		if (!s.ok || !x) {
			lines.push(`Servidor ${s.name}: NO RESPONDE${s.error ? ` (${s.error})` : ''}.`);
			continue;
		}
		const fs = x.filesystems.map((f) => `${f.mount} ${f.pct}%`).join(', ');
		lines.push(
			`Servidor ${s.name} (${x.os ?? 'Linux'}): encendido ${uptime(x.uptime)}, CPU ${x.cpu_pct ?? '?'}%${x.sensors?.cpu ? ` a ${Math.round(x.sensors.cpu.temp)} °C` : ''}, carga ${x.load[0]}, RAM ${x.mem.pct}%` +
				`${fs ? `, discos ${fs}` : ''}${x.updates ? `, ${x.updates} actualizaciones pendientes` : ''}${x.reboot_required ? ', pide reinicio' : ''}.`
		);
	}

	// Proyectos (personales, de la uni y del trabajo)
	const all = feature('proyectos') ? listProjects() : [];
	for (const [label, pj] of [
		['Proyectos personales', all.filter((p) => p.area === 'personal')],
		['Proyectos de la uni', all.filter((p) => p.area === 'uni')],
		['Proyectos del trabajo', all.filter((p) => p.area === 'trabajo')]
	] as const) {
		const inProgress = pj.filter((p) => p.status === 'progress');
		const waiting = pj.filter((p) => p.status === 'waiting');
		if (!inProgress.length && !waiting.length) continue;
		const due = (p: (typeof pj)[number]) => (p.next_due ? `, vence ${p.next_due.date}${p.next_due.text !== 'Entrega' ? ` «${p.next_due.text}»` : ''}` : '');
		lines.push(
			`${label}: ` +
				[
					inProgress.length
						? `en marcha ${inProgress.map((p) => `${p.title}${p.mode === 'phases' && p.current_phase ? ` (fase ${p.current_phase.index}/${p.phases_total}: ${p.current_phase.title})` : ''}${p.steps_total ? ` [${p.steps_done}/${p.steps_total} pasos${due(p)}]` : due(p) ? ` [${due(p).slice(2)}]` : ''}${p.next_step ? ` (siguiente: ${p.next_step})` : ''}${p.follow_note ? ` {dijo: «${p.follow_note}»${p.follow_until ? `, no insistir hasta ${p.follow_until}` : ''}}` : ''}`).join('; ')}`
						: '',
					waiting.length ? `esperando ${waiting.map((p) => `${p.title}${p.next_step ? ` (${p.next_step})` : ''}`).join('; ')}` : ''
				]
					.filter(Boolean)
					.join(' · ') +
				`. Sin empezar: ${pj.filter((p) => p.status === 'idea').length}.`
		);
	}
	// Ideas que está desarrollando el taller
	const ideas = feature('taller') ? ideasContext() : '';
	if (ideas) lines.push(ideas);

	// Servicios desplegados (URLs vigiladas)
	const svc = lab && feature('homelab') ? servicesContext() : '';
	if (svc) lines.push(svc);

	// Cuentas atrás
	if (d.countdowns.length)
		lines.push('Cuentas atrás: ' + d.countdowns.slice(0, 5).map((c) => `${c.label} en ${c.days} días`).join('; ') + '.');

	// Noticias
	if (opts.news && d.news.status === 'ok') {
		const ciber = d.news.data.items.filter((n) => n.category === 'ciber').slice(0, 5);
		const act = d.news.data.items.filter((n) => n.category !== 'ciber').slice(0, 5);
		if (ciber.length) lines.push('Titulares de ciberseguridad: ' + ciber.map((n) => `${n.title} (${n.source})`).join(' | '));
		if (act.length) lines.push('Titulares de actualidad: ' + act.map((n) => `${n.title} (${n.source})`).join(' | '));
	}
	return lines.join('\n');
}
