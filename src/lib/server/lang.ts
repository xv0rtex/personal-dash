// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El idioma de la interfaz: el elegido en Ajustes o, si no se ha tocado, el de APP_LANG (.env)
import { getSetting, setSetting } from './db';
import { isLang, type Lang } from '#lib/i18n/index.ts';

const fallback = (): Lang => {
	const v = (process.env.APP_LANG ?? '').trim().toLowerCase().slice(0, 2);
	return isLang(v) ? v : 'es';
};

export function uiLang(): Lang {
	const v = getSetting('ui.lang', '');
	return isLang(v) ? v : fallback();
}

export function setUiLang(v: unknown) {
	if (isLang(v)) setSetting('ui.lang', v);
}
