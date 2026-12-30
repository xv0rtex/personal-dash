// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cuándo mirar la ubicación sin que se lo pidas (ver geo.ts).

/** Con la web abierta no se mira otra vez si acaba de hacerlo */
export const EVERY = 10 * 60_000;
/**
 * El iPhone olvida el permiso cada vez que se cierra la web y lo vuelve a preguntar al abrirla.
 * Allí, recién abierta, solo se mira si han pasado 3 h: lo que el servidor da por buena la última (places.ts).
 */
export const REOPEN = 3 * 60 * 60_000;

/** `session`: última vez desde que se abrió la web (0 si ninguna). `stored`: última vez en este dispositivo. */
export function shouldLook(o: { now: number; session: number; stored: number; forgets: boolean }): boolean {
	if (o.session) return o.now - o.session >= EVERY;
	// Una fecha futura (reloj cambiado) no puede dejarlo parado
	if (!o.forgets || !o.stored || o.stored > o.now) return true;
	return o.now - o.stored >= REOPEN;
}

/** iPhone y iPad. El iPad se presenta como un Mac, pero con pantalla táctil. */
export const forgetsPermission = (ua: string, touch: number) => /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1);
