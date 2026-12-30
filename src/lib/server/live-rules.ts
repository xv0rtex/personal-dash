// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que se enseña en la pantalla bloqueada del iPhone (Live Activity), sin red ni base de datos.
// Va por la app de Home Assistant: https://companion.home-assistant.io/docs/notifications/live-activities

export type LiveKind = 'foco' | 'entreno' | 'prueba';
export type Live = {
	/** Cada una lleva el suyo: iOS puede ignorar una nueva con el nombre de otra que ya se cerró */
	tag: string;
	kind: LiveKind;
	title: string;
	endsAt: number;
	/** El hábito del entreno, para quitarla en cuanto conste */
	habit?: number;
	icon: string;
	sent: boolean;
	tries: number;
};

export const MIN_HA = '2026.7';
/** iOS las quita solo a las 8 horas */
export const LIVE_MAX = 8 * 60 * 60_000;

/** «2026.10.1» llega a «2026.7» */
export function atLeast(version: string, min: string): boolean {
	const [a, b] = [version, min].map((v) => v.split('.').map((x) => parseInt(x, 10) || 0));
	return a[0] !== b[0] ? a[0] > b[0] : (a[1] ?? 0) >= (b[1] ?? 0);
}

/**
 * La llamada a notify. Con cuenta atrás, el iPhone enseña el reloj en lugar del mensaje: lo que
 * importa va en el título y en critical_text (arriba a la derecha y en la isla).
 */
export function livePayload(l: Live, until: string, url: string, accent: string) {
	return {
		title: l.title,
		message: `Hasta las ${until}`,
		data: {
			tag: l.tag,
			live_update: true,
			chronometer: true,
			when: Math.round(l.endsAt / 1000),
			critical_text: `hasta ${until}`,
			notification_icon: l.icon,
			notification_icon_color: accent,
			background_color: '#15161A',
			text_color: '#F3F2EE',
			url
		}
	};
}

export const clearPayload = (tag: string) => ({ message: 'clear_notification', data: { tag } });
