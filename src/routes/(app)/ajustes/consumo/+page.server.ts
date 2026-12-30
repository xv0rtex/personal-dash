// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { aiBackend, config } from '#lib/server/config.ts';
import { voiceAccount, voiceRecordings } from '#lib/server/calls.ts';
import { claudeWindows, usageMonth, usageMonths } from '#lib/server/usage.ts';
import { localParts } from '#lib/time.ts';

export async function load({ url }) {
	const now = localParts().date.slice(0, 7);
	const q = url.searchParams.get('mes') ?? now;
	const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(q) && q <= now ? q : now;
	const usage = usageMonth(month);
	// Grabaciones de las llamadas de la lista (se juntan por la misma ref que el consumo)
	const refs = new Set(usage.recent.map((r) => r.ref));
	const [recs, account] = await Promise.all([voiceRecordings(), month === now ? voiceAccount() : Promise.resolve(null)]);
	const recordings = Object.fromEntries(recs.filter((r) => refs.has(r.ref)).map((r) => [r.ref, { file: r.file, seconds: r.seconds, bytes: r.bytes }]));
	return {
		usage,
		recordings,
		months: usageMonths(),
		current: month === now,
		// El saldo es de ahora: solo tiene sentido en el mes en curso
		account,
		// Límites de la suscripción (sesión de 5 h y semana): solo tiene sentido ahora
		claudeLimits: month === now && aiBackend() === 'cli' && config.claudeCodeToken ? claudeWindows() : null,
		claudeMode: aiBackend() === 'cli' ? (config.claudeCodeToken ? 'suscripción' : 'API (Claude Code)') : aiBackend() === 'api' ? 'API' : 'apagado'
	};
}
