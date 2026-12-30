// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Idiomas de la interfaz. El español es el original; los demás se cargan aparte, solo si se usan.
import type { Dict } from './dom';

export const LANGS = [
	{ id: 'es', label: 'Español' },
	{ id: 'en', label: 'English' }
] as const;
export type Lang = (typeof LANGS)[number]['id'];
export const isLang = (v: unknown): v is Lang => LANGS.some((l) => l.id === v);

export async function loadDict(lang: Lang): Promise<Dict | null> {
	if (lang === 'en') return (await import('./en')).EN;
	return null;
}
