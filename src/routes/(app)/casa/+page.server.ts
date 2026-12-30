// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';
import { features } from '#lib/server/features.ts';
import { integrations } from '#lib/server/config.ts';
import { widget } from '#lib/server/cache.ts';
import { loadTodos } from '#lib/server/dashboard.ts';
import { entities } from '#lib/server/integrations/homeassistant.ts';
import { homelab } from '#lib/server/integrations/proxmox.ts';
import { listServices } from '#lib/server/services.ts';
import { callsEnabled } from '#lib/server/calls.ts';
import { availableChannels } from '#lib/server/notify.ts';
import { localParts } from '#lib/time.ts';
import { printerStatus } from '#lib/server/printer.ts';
import { serverStates, serversConfigured } from '#lib/server/servers.ts';

export async function load() {
	const on = features();
	if (!on.casa && !on.recordatorios && !on.homelab) redirect(303, '/ajustes/funciones?apagada=casa');
	const [home, lab, todos, printer, servers] = await Promise.all([
		widget(on.casa && integrations.ha(), 'Configura HA_URL y HA_TOKEN', () => entities()),
		widget(on.homelab && integrations.proxmox(), 'Configura PROXMOX_URL y el token', () => homelab()),
		loadTodos(),
		printerStatus(),
		on.homelab && serversConfigured() ? serverStates().catch(() => null) : Promise.resolve(null)
	]);
	return {
		home,
		lab,
		todos,
		printer,
		servers,
		today: localParts().date,
		services: on.homelab ? listServices() : [],
		canTelegram: availableChannels().includes('telegram'),
		canCall: callsEnabled()
	};
}
