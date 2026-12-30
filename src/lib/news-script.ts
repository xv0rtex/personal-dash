// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que se lee en voz alta del resumen de noticias (lo comparten la web y el servidor)
export type ScriptBrief = { points: { title: string; text: string }[] };

const LABEL: Record<string, string> = { actualidad: 'actualidad', ciber: 'ciberseguridad', all: 'actualidad y ciberseguridad' };

/** Un trozo por punto (el primero, la entrada) */
export function newsScript(cat: string, brief: ScriptBrief): string[] {
	return [`Resumen de ${LABEL[cat] ?? 'noticias'}.`, ...brief.points.map((p) => `${p.title.replace(/[.\s]+$/, '')}. ${p.text}`)];
}
