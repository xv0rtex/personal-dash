// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Trocea el texto que va saliendo de Claude en frases para mandarlas a la voz
// según llegan, y lo limpia de cosas que no se pueden decir en voz alta.

export const HANGUP_MARK = '[COLGAR]';

/** Quita markdown, enlaces y símbolos que la voz leería de forma rara. */
export function speakable(s: string): string {
	return s
		.replace(/\[COLGAR\]/gi, '')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`([^`]+)`/g, '$1')
		.replace(/\*\*([^*]+)\*\*/g, '$1')
		.replace(/\*([^*]+)\*/g, '$1')
		.replace(/^#+\s*/gm, '')
		.replace(/^\s*[-*•]\s+/gm, '')
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		// Una URL suelta no se lee (ni «el enlace»): por teléfono no sirve de nada
		.replace(/\s*\(?https?:\/\/[^\s)]*[^\s).,;:!?]\)?/g, '')
		.replace(/[|_~>]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Palabras con las que no se acaba una frase: si es lo último que se oyó, seguramente ibas a seguir. */
const DANGLING = /(^|\s)(y|e|o|u|ni|pero|pues|que|porque|si|como|cuando|aunque|entonces|de|del|a|al|en|con|sin|por|para|el|la|los|las|un|una|mi|tu|su|es que|o sea)$/i;

/** ¿Se ha quedado a medias? («Y tranquilo, pues…»): la transcripción acaba en puntos suspensivos o en una palabra suelta. */
export function unfinished(text: string): boolean {
	const t = text.trim();
	if (/(\.{3}|…)$/.test(t)) return true;
	// Con el cierre puesto («¿Y eso por qué?», «Vale, sí.») es una frase entera
	if (/[.!?]$/.test(t)) return false;
	return DANGLING.test(t.replace(/[,;:]$/, ''));
}

/** ¿Dice que ha apuntado algo? Para dejar constancia si lo dice sin haber usado ninguna herramienta. */
export const claimsSaved = (text: string) => /(^|[.!?¡¿]\s*|\b(lo he|te lo he|queda|ya está)\s+)(apuntad|guardad|anotad)[oa]s?\b/i.test(text);

/**
 * Acumula texto y devuelve las frases completas. La primera frase de cada
 * respuesta se corta antes (en una coma si hace falta) para que empiece a sonar cuanto antes.
 */
export class SentenceSplitter {
	private buf = '';
	private emitted = 0;

	push(delta: string): string[] {
		this.buf += delta;
		const out: string[] = [];
		for (;;) {
			const cut = this.findCut();
			if (cut < 0) break;
			const piece = this.buf.slice(0, cut).trim();
			this.buf = this.buf.slice(cut);
			if (piece) {
				out.push(piece);
				this.emitted++;
			}
		}
		return out;
	}

	flush(): string[] {
		const rest = this.buf.trim();
		this.buf = '';
		return rest ? [rest] : [];
	}

	private findCut(): number {
		const b = this.buf;
		const min = this.emitted === 0 ? 12 : 30;
		// Fin de frase seguido de espacio o salto
		const re = /[.!?…:;]["»”)]?(\s|$)|\n/g;
		let m: RegExpExecArray | null;
		while ((m = re.exec(b))) {
			const end = m.index + m[0].length;
			if (m[0] === '\n' && end > 2) return end;
			if (end >= min && m[1] !== undefined && (m[1] !== '' || false)) return end;
		}
		// Frase muy larga sin punto: cortar en una coma
		const limit = this.emitted === 0 ? 70 : 140;
		if (b.length > limit) {
			const comma = b.lastIndexOf(', ', limit);
			if (comma > 20) return comma + 2;
		}
		return -1;
	}
}
