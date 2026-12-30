// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tareas en segundo plano: avisos de salida, recordatorios de hábitos,
// sincronización de hábitos desde Home Assistant y resumen matinal.
import { feature } from './features';
import { markTick } from './errlog';
import { importReminders } from './reminders-import';
import { building } from '$app/env';
import { db, getSetting } from './db';
import { integrations } from './config';
import { nextTrip } from './trips';
import { habitViews, listHabits, setLog } from './habits';
import { sensorValue } from './integrations/homeassistant';
import { streakText } from './habit-rules';
import { applySleepGuess } from './health';
import { settleHabits } from './inbox';
import { canNotify, checkReminders, cleanupRefs, flushNotices, send, startNotificationListeners } from './notify';
import { onTelegramFile, onTelegramText } from './telegram-bot';
import { hhmmToMinutes, localParts } from '#lib/time.ts';

const g = globalThis as unknown as { __vidaScheduler?: NodeJS.Timeout };

function once(key: string): boolean {
	const r = db.prepare('INSERT OR IGNORE INTO notifications_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now());
	return r.changes > 0;
}

async function tick() {
	markTick();
	const now = localParts();
	const nowMin = now.hour * 60 + now.minute;

	// Los de hábitos que ya has marcado dejan de estar pendientes (antes de mandar los pospuestos)
	if (feature('habitos')) settleHabits();

	// Sin sueño del reloj: desde que lanzó el atajo de la llamada hasta la alarma
	if (feature('habitos')) applySleepGuess();

	// Lo que quede por traer de Home Assistant (una vez, al actualizar)
	await importReminders();

	// Foco y la pantalla bloqueada: cerrar lo que ha acabado y mandar lo que quedó a medias
	const { finishDue } = await import('./focus');
	finishDue();
	const { checkTraining } = await import('./training-live');
	if (feature('habitos')) await checkTraining(now).catch((e) => console.error('[entreno]', e instanceof Error ? e.message : e));
	const { sweepLive } = await import('./live');
	void sweepLive();

	if (canNotify()) {
		// Los que fallaron o esperaban al final del silencio
		await flushNotices().catch((e) => console.error('[notify]', e));

		// Aviso de salida
		if (feature('traslados') && getSetting('schedule.notify', '1') === '1') {
			const before = Number(getSetting('schedule.notifyBefore', '15')) || 15;
			const trip = await nextTrip().catch(() => null);
			if (trip?.isToday) {
				for (const leg of trip.legs) {
					const diff = hhmmToMinutes(leg.leave) - nowMin;
					if (diff <= before && diff >= 0 && once(`leave:${trip.date}:${leg.id}`)) {
						await send({
							kind: 'salida',
							title: `Sal a las ${leg.leave}`,
							body:
								leg.anchor === 'leave'
									? `${leg.title}: ${leg.from_label} → ${leg.to_label}. Llegarás sobre las ${leg.arrive_time} (${leg.minutes} min${leg.live ? ' con tráfico' : ''}).`
									: `${leg.title}: ${leg.from_label} → ${leg.to_label} para llegar a las ${leg.arrive_time} (${leg.minutes} min${leg.live ? ' con tráfico' : ''}).`,
							// Pasada la hora de salir ya no sirve
							urgent: true,
							ttlMin: diff + 5,
							path: '/'
						}).catch((e) => console.error('[notify]', e));
					}
				}
			}
		}

		// Recordatorios de hábitos
		for (const h of feature('habitos') ? habitViews() : []) {
			if (!h.reminder_time || !h.scheduledToday || h.doneToday) continue;
			const late = nowMin - hhmmToMinutes(h.reminder_time);
			if (late >= 0 && late < 5 && once(`habit:${now.date}:${h.id}`)) {
				await send({
					kind: 'habito',
					title: 'Hábito pendiente',
					body: `Aún no has marcado «${h.name}» hoy.${h.weekly ? ` Llevas ${h.weekDone} de ${h.weekly} esta semana.` : ''}${h.streak > 1 ? ` Llevas ${streakText(h)}${h.streak >= h.best ? ', tu récord' : ''}.` : ''}`,
					habit: { habitId: h.id, date: now.date, name: h.name },
					timed: true,
					path: '/objetivos'
				}).catch((e) => console.error('[notify]', e));
			}
		}

		// Recordatorios con fecha de aviso
		if (feature('recordatorios')) await checkReminders().catch((e) => console.error('[recordatorios]', e));

		// Entregas y exámenes (proyectos y calendario de la uni): el día antes y el mismo día
		const { checkDeadlines } = await import('./uni');
		if (feature('proyectos')) await checkDeadlines().catch((e) => console.error('[entregas]', e));
	}

	// La iniciativa de TARS: buenos días, ronda y cierre (en segundo plano: escribir tarda)
	import('./tars').then((m) => m.runTars(now)).catch((e) => console.error('[tars]', e instanceof Error ? e.message : e));

	// Avisos puestos dentro de los proyectos (mensaje o llamada)
	const { runProjectReminders } = await import('./uni');
	if (feature('proyectos')) await runProjectReminders().catch((e) => console.error('[avisos de proyecto]', e));

	// Fechas de los proyectos en Google Calendar (solo llama a Google si algo ha cambiado)
	const { syncProjectCalendar } = await import('./projectcal');
	if (feature('proyectos')) await syncProjectCalendar().catch(() => {});

	// Servicios desplegados (URLs vigiladas): una ronda por minuto
	const { runServiceChecks } = await import('./services');
	if (feature('homelab')) await runServiceChecks().catch((e) => console.error('[servicios]', e));

	// Temperaturas del servidor (CPU y discos): aviso si se calientan
	// Los demás servidores: caídos o con el disco lleno
	const { runServerChecks } = await import('./servers');
	if (feature('homelab')) await runServerChecks().catch((e) => console.error('[servidores]', e));
	const { runTempChecks } = await import('./temps');
	if (feature('homelab')) await runTempChecks().catch((e) => console.error('[temperaturas]', e));

	// Historial de los discos (temperatura, desgaste y escrito)
	const { sampleDrives } = await import('./diskhealth');
	if (feature('homelab')) await sampleDrives().catch((e) => console.error('[discos]', e));
	// Espacio ocupado en el Proxmox: histórico y aviso si se llena
	const { runSpaceChecks } = await import('./space');
	if (feature('homelab')) await runSpaceChecks().catch((e) => console.error('[espacio]', e instanceof Error ? e.message : e));

	// Llamadas de Claude (programadas y la de buenos días)
	const { runDueCalls, callsEnabled } = await import('./calls');
	if (feature('llamadas') && callsEnabled()) await runDueCalls().catch((e) => console.error('[llamadas]', e));

	if (integrations.ha() && feature('habitos')) {
		// Hábitos alimentados por un sensor de HA (cada 10 min)
		if (now.minute % 10 === 0 && once(`hasync:${now.date}:${now.hour}:${now.minute}`)) {
			for (const h of listHabits().filter((x) => x.source === 'ha' && x.source_ref)) {
				const v = await sensorValue(h.source_ref!).catch(() => null);
				if (v !== null) setLog(h.id, now.date, v);
			}
		}
	}

	// openGym: entrenos nuevos, corregidos o borrados (cada 5 min, en segundo plano)
	if (feature('habitos') && now.minute % 5 === 0 && once(`gym:${now.date}:${now.hour}:${now.minute}`)) {
		import('./gym')
			.then((m) => m.gymRound())
			.catch((e) => console.error('[opengym]', e instanceof Error ? e.message : e));
	}

	// Correo: clasificar lo que llega (cada 2 min, en segundo plano: no frena la ronda; solo gasta IA si hay correo nuevo)
	if (feature('correo') && now.minute % 2 === 0 && once(`mailclass:${now.date}:${now.hour}:${now.minute}`)) {
		import('./mail-classify')
			.then((m) => m.classifyNew())
			.catch((e) => console.error('[correo]', e instanceof Error ? e.message : e));
	}

	// Resumen del día pregenerado a las 06:30 para que al abrir ya esté listo
	if (integrations.claude() && now.hour === 6 && now.minute >= 30 && once(`summary:${now.date}`)) {
		const { getSummary } = await import('./summary');
		await getSummary(true).catch((e) => console.error('[summary]', e));
	}

	// Repaso semanal: los domingos por la tarde
	import('./weekly')
		.then((m) => m.runWeeklyReview(now))
		.catch((e) => console.error('[repaso]', e instanceof Error ? e.message : e));

	// Limpieza
	// Cerebro: commit nocturno en el git local del vault
	if (feature('cerebro') && integrations.taller()) {
		const { cerebroReady, runCerebroCommit } = await import('./cerebro');
		if (cerebroReady()) await runCerebroCommit(now).catch((e) => console.error('[cerebro]', e));
	}
	// Cerebro (la memoria antigua ya se exportó a raw/import/; el dashboard ya no escribe fuera de raw/inbox)
	if (feature('cerebro')) {
		const { cerebroActive } = await import('./cerebro');
		// El bibliotecario: el repaso nocturno (y, al acabar, el aviso)
		if (cerebroActive() && integrations.taller()) {
			const { runLibrarianTick } = await import('./cerebro');
			await runLibrarianTick(now).catch((e) => console.error('[bibliotecario]', e));
		}
		// Conflictos de Syncthing en el vault: cada 10 minutos
		if (cerebroActive() && now.minute % 10 === 5) {
			const { checkConflicts } = await import('./cerebro');
			await checkConflicts().catch((e) => console.error('[cerebro] conflictos:', e));
		}
	}

	if (now.hour === 4 && once(`cleanup:${now.date}`)) {
		db.prepare('DELETE FROM notifications_sent WHERE sent_at < ?').run(Date.now() - 7 * 86400000);
		db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
		db.prepare("DELETE FROM actions WHERE created_at < ?").run(Date.now() - 30 * 86400000);
		cleanupRefs();
		import('./diskhealth').then((m) => m.cleanupDrives()).catch(() => {});
		import('./space').then((m) => m.cleanupSpace()).catch(() => {});
		import('./talk').then((m) => m.cleanupTalk()).catch(() => {});
		db.prepare('DELETE FROM nudges WHERE created_at < ?').run(Date.now() - 180 * 86400000);
		import('./chatfiles').then((m) => m.cleanChatFiles()).catch(() => {});
		import('./mail-labels').then((m) => m.pruneLabels()).catch(() => {});
	}
}

export function startScheduler() {
	if (building || g.__vidaScheduler) return;
	startNotificationListeners(onTelegramText, onTelegramFile);
	void importReminders();
	g.__vidaScheduler = setInterval(() => {
		tick().catch((e) => console.error('[scheduler]', e));
	}, 30_000);
}
