// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El texto del resumen del día y sus partes. Lo parte la tarjeta de Hoy.

const BRAIN = 'En tu cerebro desde ayer:';

/**
 * Se guarda como texto: titular, línea en blanco, texto y, si hay, lo apuntado en el cerebro.
 * Si no viene con ese formato (los de antes o un despiste del modelo), la primera frase hace de titular.
 */
export function splitSummary(text: string): { headline: string; body: string; brain: string } {
	const parts = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
	const brain = parts.length > 1 && parts.at(-1)!.startsWith(BRAIN) ? parts.pop()! : '';
	let headline = parts.shift()?.replace(/^#+\s*/, '') ?? '';
	if (!parts.length || headline.length > 140) {
		const m = /^([\s\S]{8,140}?[.!?])(\*\*)?\s+(?=\S)/.exec(headline);
		// Con una negrita a medias no se corta: quedarían asteriscos sueltos
		const cut = m && (m[0].match(/\*\*/g)?.length ?? 0) % 2 === 0 ? m[0] : '';
		if (cut) {
			parts.unshift(headline.slice(cut.length).trim());
			headline = cut.trim();
		} else if (headline.length > 140) {
			parts.unshift(headline);
			headline = '';
		}
	}
	return { headline, body: parts.join('\n\n'), brain };
}
