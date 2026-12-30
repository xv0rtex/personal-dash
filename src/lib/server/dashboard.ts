// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Reúne todos los widgets de "Hoy" en paralelo. Cada uno falla por separado.
import { feature, features } from './features';
import { integrations } from './config';
import { widget } from './cache';
import * as google from './integrations/google';
import * as ha from './integrations/homeassistant';
import { todoLists } from './reminders';
import { news } from './integrations/news';
import { weather } from './integrations/weather';
import { homelab } from './integrations/proxmox';
import { monthCard } from './integrations/gastos';
import { mailEnabled, mailList, unreadCounts } from './mail';
import { nextTrip, todayHasTrips, tripsEnabled } from './trips';
import { globalHeatmap, habitViews } from './habits';
import { listCountdowns } from './countdowns';
import { serverStates, serversConfigured } from './servers';
import { upcomingOccasions } from './gifts';
import { frenoStats } from './freno';
import { trainToday } from './training';
import { focusView } from './focus';

function giftTeaser() {
	const o = upcomingOccasions(45).find((x) => x.ideas + x.bought > 0 || !x.key.startsWith('cumple-'));
	return o ? { label: o.key.startsWith('cumple-') ? 'Un cumpleaños' : o.label, days: o.days, pending: o.ideas } : { label: '', days: -1, pending: 0 };
}
import { addDays, localParts, weekdayOf } from '#lib/time.ts';

export async function loadAgenda(from: string, to: string) {
	return widget(
		integrations.google() && google.isConnected(),
		integrations.google() ? 'Conecta Google Calendar en Ajustes › Integraciones' : 'Falta GOOGLE_CLIENT_ID en el .env',
		() => google.listEvents(from, to)
	);
}

export async function loadTodos() {
	return widget(feature('recordatorios'), '', async () => todoLists());
}

export async function loadDashboard() {
	const today = localParts().date;
	const monday = addDays(today, -weekdayOf(today));
	const on = features();
	const habits = on.habitos ? habitViews() : [];
	const [agenda, todos, newsW, weatherW, lab, home, trip, gastos] = await Promise.all([
		loadAgenda(monday, addDays(monday, 13)),
		loadTodos(),
		widget(on.noticias, '', () => news(30)),
		widget(true, '', () => weather()),
		widget(on.homelab && integrations.proxmox(), 'Configura PROXMOX_URL y el token', () => homelab()),
		widget(on.casa && integrations.ha(), 'Configura HA_URL y HA_TOKEN', () => ha.entities()),
		widget(on.traslados && tripsEnabled(), 'Elige tu calendario de traslados en Ajustes › Traslados', () => nextTrip()),
		widget(on.gastos && integrations.gastos(), 'Pon GASTOS_URL y GASTOS_TOKEN en el .env', () => monthCard())
	]);
	// Los demás servidores (Ajustes › Servidores): si tardan, la página no espera
	const servers = on.homelab && serversConfigured() ? await Promise.race([serverStates(), new Promise<null>((r) => setTimeout(() => r(null), 2500))]).catch(() => null) : null;
	const travelToday = on.traslados ? await todayHasTrips().catch(() => false) : false;
	// Correos sin leer (si el servidor tarda, la página no espera: sale en la siguiente)
	const mail = on.correo && mailEnabled()
		? await Promise.race([
				Promise.all([unreadCounts(), mailList({ unread: true, limit: 40 })])
					.then(([c, l]) => ({ unread: c.reduce((s, x) => s + x.unread, 0), important: l.items.filter((i) => i.label?.important).length }))
					.catch(() => null),
				new Promise<null>((r) => setTimeout(() => r(null), 2500))
			])
		: null;
	return {
		today,
		agenda,
		todos,
		news: newsW,
		weather: weatherW,
		homelab: lab,
		home,
		trip,
		gastos,
		mail,
		travelToday,
		habits,
		heatmap: globalHeatmap(habits),
		countdowns: on.cuentas ? listCountdowns() : [],
		servers,
		train: on.habitos ? trainToday() : null,
		focus: on.foco ? focusView() : null,
		freno: on.freno ? frenoStats() : [],
		// Regalos: solo un acceso discreto en Hoy (lo próximo, sin nombres: Hoy lo puede ver cualquiera)
		gifts: on.regalos ? giftTeaser() : null
	};
}

export type Dashboard = Awaited<ReturnType<typeof loadDashboard>>;
