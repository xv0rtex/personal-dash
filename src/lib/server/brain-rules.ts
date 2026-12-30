// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Con qué cabeza contesta TARS: la rápida (Haiku) para casi todo y la grande (Sonnet) solo cuando la
// petición pide pensar. La grande gasta unas 20 veces más por palabra, así que en una suscripción Pro
// se nota. Reglas sueltas, con pruebas en brain-rules.test.ts.
export const BRAINS = ['auto', 'rapida', 'lista'] as const;
export type Brain = (typeof BRAINS)[number];

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Lo que suele pedir razonar: planificar, comparar, decidir, redactar, entender por qué */
const HARD = [
	/\b(planific|organiza(me|r|mos)\b|reorganiz|replanific|prioriza)/,
	/\bplan (de|para|con)\b/,
	/\b(analiza|analisis|compara|comparativa|evalua|valora|revisa a fondo|a fondo|en profundidad|en detalle)/,
	/\b(que harias|que opinas|que me recomiendas|aconsej|ayudame a (decidir|pensar|elegir)|pros y contras|merece la pena|deberia)/,
	/\b(estrategia|patron(es)?|tendencia|por que (no|me|estoy|llevo|siempre|nunca))\b/,
	/\b(redacta|escribeme|preparame|resume(me)? todo)\b/,
	/\b(piensa|piensalo|razona)\b/
];

/** ¿Merece la cabeza grande? Solo mira lo que has escrito, no los avisos ni lo citado */
export function isHard(text: string): boolean {
	const t = plain(text);
	return t.length > 600 || HARD.some((r) => r.test(t));
}

export function pickBrain(mode: Brain, text: string, pressure: 'bien' | 'justo' | 'agotado'): 'rapida' | 'lista' {
	if (mode !== 'auto') return mode;
	return pressure === 'bien' && isHard(text) ? 'lista' : 'rapida';
}
