// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cuánto queda de la suscripción de Claude: reglas que no dependen de nada (con pruebas en
// limit-rules.test.ts). Los datos los da Claude Code en cada respuesta (rate_limit_event): qué parte
// de la sesión de 5 horas y de la semana lleva gastada TODA la cuenta, no solo el dashboard.
export type Window = { used: number; resetsAt: number };
export type RealLimits = { session: Window | null; week: Window | null; status: 'allowed' | 'allowed_warning' | 'rejected'; at: number };

type RawWindow = { utilization?: unknown; resetsAt?: unknown };
type RawInfo = { status?: unknown; resetsAt?: unknown; unifiedWindows?: Record<string, RawWindow | undefined> };

const win = (w: RawWindow | undefined): Window | null => {
	const used = Number(w?.utilization);
	const reset = Number(w?.resetsAt);
	if (w?.utilization === undefined || !Number.isFinite(used) || used < 0 || !Number.isFinite(reset) || reset <= 0) return null;
	return { used: Math.min(used, 1.5), resetsAt: reset * 1000 };
};

/** Lo que manda Claude Code, comprobado. null si no trae nada que sirva. */
export function parseLimits(info: unknown, now: number): RealLimits | null {
	if (!info || typeof info !== 'object') return null;
	const i = info as RawInfo;
	const status = i.status === 'rejected' || i.status === 'allowed_warning' ? i.status : 'allowed';
	const session = win(i.unifiedWindows?.five_hour);
	const week = win(i.unifiedWindows?.seven_day);
	if (!session && !week && status === 'allowed') return null;
	return { session, week, status, at: now };
}

/** Una ventana que ya se ha reiniciado no cuenta */
export const alive = (w: Window | null, now: number): Window | null => (w && w.resetsAt > now ? w : null);

/**
 * Cómo vamos: 'bien'; 'justo' (en el chat, el modelo pequeño; TARS no piensa por su cuenta) o 'agotado'.
 * La semana se mide contra el ritmo: un 60 % el primer día es ir justo; el último, ir sobrado.
 */
export function pressure(l: RealLimits | null, now: number): 'bien' | 'justo' | 'agotado' {
	if (!l) return 'bien';
	const s = alive(l.session, now);
	const w = alive(l.week, now);
	if ((s && s.used >= 1) || (w && w.used >= 1)) return 'agotado';
	if (s && s.used >= 0.75) return 'justo';
	if (w) {
		const gone = 1 - (w.resetsAt - now) / (7 * 86_400_000);
		if (w.used >= 0.9 || (w.used >= 0.5 && w.used > gone + 0.2)) return 'justo';
	}
	return 'bien';
}
