// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Los últimos errores y avisos del servidor (lo que sale por console.error / console.warn), para
// verlos en Ajustes › Diagnóstico sin tener que mirar los logs de Docker. Solo en memoria.
export type LoggedError = { at: number; level: 'error' | 'warn'; text: string; count: number };

const g = globalThis as unknown as { __vidaErrLog?: LoggedError[]; __vidaErrHooked?: boolean; __vidaTick?: number };
const MAX = 60;

const fmt = (a: unknown): string => {
	if (a instanceof Error) return a.message;
	if (typeof a === 'string') return a;
	try {
		return JSON.stringify(a);
	} catch {
		return String(a);
	}
};

// Nada de claves en pantalla: se tapan los tokens que puedan colarse en un mensaje
const scrub = (s: string) =>
	s
		.replace(/(sk-ant-[a-z0-9-]{4})[A-Za-z0-9_-]+/g, '$1…')
		.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1…')
		.replace(/([?&](?:token|key|secret|access_token|api_key)=)[^&\s]+/gi, '$1…')
		.replace(/\b(eyJ[A-Za-z0-9_-]{6})[A-Za-z0-9._-]{20,}/g, '$1…');

export function hookErrorLog() {
	if (g.__vidaErrHooked) return;
	g.__vidaErrHooked = true;
	g.__vidaErrLog ??= [];
	for (const level of ['error', 'warn'] as const) {
		const orig = console[level].bind(console);
		console[level] = (...args: unknown[]) => {
			orig(...args);
			try {
				const text = scrub(args.map(fmt).join(' ')).slice(0, 500);
				const log = g.__vidaErrLog!;
				const last = log[log.length - 1];
				if (last && last.text === text && last.level === level) {
					last.count++;
					last.at = Date.now();
				} else {
					log.push({ at: Date.now(), level, text, count: 1 });
					if (log.length > MAX) log.shift();
				}
			} catch {
				/* el registro nunca rompe nada */
			}
		};
	}
}

export const recentErrors = (): LoggedError[] => [...(g.__vidaErrLog ?? [])].reverse();
export const clearErrors = () => void (g.__vidaErrLog = []);

/** El planificador avisa de que sigue vivo en cada ronda */
export const markTick = () => void (g.__vidaTick = Date.now());
export const lastTick = () => g.__vidaTick ?? null;
