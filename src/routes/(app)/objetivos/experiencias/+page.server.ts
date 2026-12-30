// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { widget } from '#lib/server/cache.ts';
import { integrations } from '#lib/server/config.ts';
import { experiencesView } from '#lib/server/experiencias.ts';
import { trips } from '#lib/server/integrations/tripvault.ts';

export const load = () => ({
	...experiencesView(),
	// Sin esperarla: si TripVault tarda, la página sale igual y los viajes llegan después
	viajes: widget(integrations.tripvault(), 'Pon TRIPVAULT_URL y TRIPVAULT_TOKEN en el .env para ver aquí tus viajes de TripVault.', trips)
});
