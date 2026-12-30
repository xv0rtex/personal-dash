// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Altavoz de casa: que el asistente diga cosas en voz alta por los Echo de Alexa, a través de la
// integración Alexa Media Player de Home Assistant (notify.alexa_media). Solo habla: no escucha.
// Sirve como canal de avisos (recordatorios, cuándo salir…) y como herramienta del asistente.
import { feature } from './features';
import { integrations } from './config';
import { getSetting, setSetting } from './db';
import * as ha from './integrations/homeassistant';
import { localParts } from '#lib/time.ts';

export type SpeakerMode = 'announce' | 'tts';
export type SpeakerSettings = {
	/** media_player de los Echo por los que habla */
	entities: string[];
	/** announce: con el «ding» de anuncio · tts: solo la voz */
	mode: SpeakerMode;
	/** Horas en las que no habla (salvo que se lo pidas tú expresamente) */
	quietFrom: string;
	quietTo: string;
};

const DEFAULTS: SpeakerSettings = { entities: [], mode: 'announce', quietFrom: '23:00', quietTo: '08:30' };
const HM = /^\d{2}:\d{2}$/;

export function speakerSettings(): SpeakerSettings {
	try {
		const s = JSON.parse(getSetting('speaker', '{}')) as Partial<SpeakerSettings>;
		return {
			entities: Array.isArray(s.entities) ? s.entities.filter((e) => typeof e === 'string' && e.startsWith('media_player.')) : [],
			mode: s.mode === 'tts' ? 'tts' : 'announce',
			quietFrom: HM.test(s.quietFrom ?? '') ? s.quietFrom! : DEFAULTS.quietFrom,
			quietTo: HM.test(s.quietTo ?? '') ? s.quietTo! : DEFAULTS.quietTo
		};
	} catch {
		return { ...DEFAULTS };
	}
}

export function saveSpeakerSettings(s: Partial<SpeakerSettings>) {
	const cur = speakerSettings();
	const next: SpeakerSettings = {
		entities: Array.isArray(s.entities) ? [...new Set(s.entities)].filter((e) => typeof e === 'string' && e.startsWith('media_player.')).slice(0, 10) : cur.entities,
		mode: s.mode === 'tts' || s.mode === 'announce' ? s.mode : cur.mode,
		quietFrom: s.quietFrom && HM.test(s.quietFrom) ? s.quietFrom : cur.quietFrom,
		quietTo: s.quietTo && HM.test(s.quietTo) ? s.quietTo : cur.quietTo
	};
	setSetting('speaker', JSON.stringify(next));
	return next;
}

/** Hay altavoces elegidos (y Home Assistant): se puede usar como canal de avisos. */
export const speakerReady = () => feature('altavoz') && integrations.ha() && speakerSettings().entities.length > 0;

/** ¿Está instalada Alexa Media Player en Home Assistant? */
export async function alexaInstalled(): Promise<boolean> {
	if (!integrations.ha()) return false;
	return ha.hasService('notify', 'alexa_media').catch(() => false);
}

/** Los Echo que ve Home Assistant (los media_player de Alexa Media Player). */
export async function speakerDevices(): Promise<{ id: string; name: string; state: string }[]> {
	if (!integrations.ha()) return [];
	const all = (await ha.rawStates()).filter((s) => s.entity_id.startsWith('media_player.'));
	// Alexa Media Player pone estos atributos en sus reproductores; si no los encuentra, todos
	const alexa = all.filter((s) => 'last_called' in s.attributes || 'dnd' in s.attributes || 'connected_bluetooth' in s.attributes);
	return (alexa.length ? alexa : all)
		.map((s) => ({ id: s.entity_id, name: String(s.attributes.friendly_name ?? s.entity_id), state: s.state }))
		.sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/** ¿Es hora de silencio? (el tramo puede cruzar la medianoche: 23:00–08:30) */
export function isQuiet(now = Date.now(), s = speakerSettings()): boolean {
	const p = localParts(new Date(now));
	const t = p.hour * 60 + p.minute;
	const a = mins(s.quietFrom);
	const b = mins(s.quietTo);
	if (a === b) return false;
	return a < b ? t >= a && t < b : t >= a || t < b;
}

/** Lo que va a decir Alexa: sin Markdown, enlaces ni emojis, y no demasiado largo. */
export function speakable(text: string, max = 600): string {
	return text
		.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
		.replace(/https?:\/\/\S+/g, '')
		.replace(/[*_`#>~|]/g, '')
		.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, max);
}

/**
 * Lo dice en voz alta. En horas de silencio no habla (devuelve 'quiet') salvo con force,
 * que es para cuando lo pides tú expresamente.
 */
export async function say(text: string, opts: { force?: boolean; entities?: string[] } = {}): Promise<'said' | 'quiet'> {
	if (!integrations.ha()) throw new Error('Home Assistant no está configurado');
	const s = speakerSettings();
	const targets = opts.entities?.length ? opts.entities : s.entities;
	if (!targets.length) throw new Error('No hay ningún altavoz elegido (Ajustes › Avisos › Altavoz de casa)');
	const message = speakable(text);
	if (!message) throw new Error('No hay nada que decir');
	if (!opts.force && isQuiet(Date.now(), s)) return 'quiet';
	await ha.callService('notify', 'alexa_media', {
		message,
		target: targets,
		data: s.mode === 'announce' ? { type: 'announce', method: 'speak' } : { type: 'tts' }
	});
	return 'said';
}
