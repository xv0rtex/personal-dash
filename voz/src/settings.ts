// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Ajustes que se cambian desde la web del dashboard (Ajustes › Llamadas): el modelo con el
// que empiezan tus llamadas, cuántos días se guardan las grabaciones y el tope de llamadas
// salientes por hora. Se leen al arrancar, cada 30 s y al empezar
// cada llamada; si el dashboard no responde, manda CLAUDE_MODEL del .env.
import { callDash } from './dash.js';
import { config } from './config.js';

const MODELS = ['haiku', 'sonnet', 'opus'];
let model: string | null = null;
let days: number | null = null;
let perHour: number | null = null;
let last = 0;
let inflight: Promise<void> | null = null;

/** Días que se guardan las grabaciones: 0 = no se graba, -1 = siempre. */
export function recordDays(): number {
	if (days !== null) return days;
	const env = Number(process.env.RECORDINGS_DAYS ?? 30);
	return Number.isFinite(env) ? Math.max(-1, Math.round(env)) : 30;
}

/** Llamadas salientes como mucho por hora: 0 = sin tope. Sin elegir, OUTBOUND_PER_HOUR (6). */
export function outboundPerHour(): number {
	return perHour ?? config.outboundPerHour;
}

/** Modelo con el que empieza una llamada tuya. */
export function defaultModel(): string {
	return model ?? config.claudeModel;
}

export function refreshSettings(): Promise<void> {
	if (inflight) return inflight;
	inflight = (async () => {
		try {
			const s = JSON.parse(await callDash('voice_settings', {}, 2500)) as { model?: string; record_days?: number | null; per_hour?: number | null };
			perHour = typeof s.per_hour === 'number' && Number.isFinite(s.per_hour) && s.per_hour >= 0 ? Math.round(s.per_hour) : null;
			days = typeof s.record_days === 'number' && Number.isFinite(s.record_days) ? Math.max(-1, Math.round(s.record_days)) : null;
			const next = s.model && MODELS.includes(s.model) ? s.model : null;
			if (next !== model && last) console.log(`[voz] modelo por defecto: ${next ?? `${config.claudeModel} (del .env)`}`);
			model = next;
			last = Date.now();
		} catch {
			/* sin dashboard: se queda lo último que se supo (o el .env) */
		}
	})().finally(() => (inflight = null));
	return inflight;
}

export function startSettings() {
	refreshSettings().then(() => {
		last ||= Date.now();
		console.log(`[voz] las llamadas empiezan con ${defaultModel()}${model ? ' (elegido en el dashboard)' : ' (del .env)'}`);
	});
	setInterval(() => refreshSettings(), 30_000).unref();
}
