// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Datos de Salud del iPhone (con un atajo) para los hábitos de pasos y sueño.
//   POST { steps?, sleep?, sleep_minutes?, sleep_hours?, date?, sleep_date? }
//   sleep: las muestras de «Análisis del sueño», una por línea: «inicio;fin;valor»
//   GET  → qué hábitos están enlazados (para comprobar el token)
import { readBody, v1 } from '#lib/server/api-v1.ts';
import { HEALTH_METRICS, ingestHealth } from '#lib/server/health.ts';
import { listHabits } from '#lib/server/habits.ts';

export const GET = v1('health', () => ({
	habits: listHabits()
		.filter((h) => h.source === 'health')
		.map((h) => ({ name: h.name, metric: h.source_ref, goal: h.goal, unit: h.unit })),
	metrics: HEALTH_METRICS.map((m) => m.id)
}));

export const POST = v1('health', async ({ request }) => ingestHealth(await readBody(request)));
