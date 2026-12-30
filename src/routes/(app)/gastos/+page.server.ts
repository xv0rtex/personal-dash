// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { integrations } from '#lib/server/config.ts';
import { widget } from '#lib/server/cache.ts';
import { currentMonth, monthSummary } from '#lib/server/integrations/gastos.ts';

export async function load({ url }) {
	const now = currentMonth();
	const q = url.searchParams.get('m') ?? '';
	// Un mes válido y no del futuro
	// Por defecto, sin la cuenta excluida; ?todas=1 para verlas todas
	const sin = url.searchParams.get('todas') !== '1';
	const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) && q <= now ? q : now;
	return {
		month,
		now,
		sin,
		gastos: await widget(integrations.gastos(), 'Pon GASTOS_URL y GASTOS_TOKEN en el .env (el token lo generas en los Ajustes de tu web de gastos)', () =>
			monthSummary(month, sin)
		)
	};
}
