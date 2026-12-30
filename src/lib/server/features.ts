// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Funciones opcionales: qué está encendido (Ajustes › Funciones) y qué le falta a cada una.
import { FEATURES, TOOL_FEATURE, type FeatureDef, type FeatureId, type FeatureMap } from '#lib/features.ts';
import { config, integrations } from './config';
import { getSetting, setSetting } from './db';
import { cerebroReady } from './cerebro';

let cache: { raw: string; map: FeatureMap } | null = null;

/** Lo que has elegido tú; lo demás, de serie (FEATURES_DEFAULT: «none», «base» o «all») */
export function features(): FeatureMap {
	const raw = getSetting('features', '{}');
	if (cache?.raw === raw) return cache.map;
	let saved: Partial<Record<FeatureId, boolean>> = {};
	try {
		saved = JSON.parse(raw);
	} catch {
		/* vacío */
	}
	const map = {} as FeatureMap;
	for (const f of FEATURES) map[f.id] = typeof saved[f.id] === 'boolean' ? saved[f.id]! : config.featuresDefault === 'all' || (config.featuresDefault === 'base' && f.base);
	// Las que cuelgan de otra (la impresora de Casa, la Uni de Proyectos) se apagan con ella
	for (const f of FEATURES) if (f.parent && !map[f.parent]) map[f.id] = false;
	cache = { raw, map };
	return map;
}

export const feature = (id: FeatureId): boolean => features()[id];

export function setFeatures(changes: Partial<Record<FeatureId, boolean>>) {
	let saved: Partial<Record<FeatureId, boolean>> = {};
	try {
		saved = JSON.parse(getSetting('features', '{}'));
	} catch {
		/* vacío */
	}
	for (const f of FEATURES) if (typeof changes[f.id] === 'boolean') saved[f.id] = changes[f.id];
	setSetting('features', JSON.stringify(saved));
	cache = null;
	// Al encender el cerebro, Syncthing crea su carpeta y la comparte con tu Mac
	if (changes.cerebro === true) import('./sync').then((m) => m.resyncSetup()).catch(() => {});
}

/** ¿Está configurado lo que necesita? (null = no necesita nada) */
async function ready(id: FeatureId): Promise<boolean | null> {
	switch (id) {
		case 'casa':
		case 'impresora':
		case 'altavoz':
			return integrations.ha();
		case 'homelab':
			return integrations.proxmox();
		case 'gastos':
			return integrations.gastos();
		case 'traslados':
			return integrations.maps();
		case 'llamadas':
			return integrations.call();
		case 'taller':
			return integrations.taller();
		case 'mac':
			return integrations.sync();
		case 'cerebro':
			return cerebroReady();
		case 'correo':
			return (await import('./mail')).mailEnabled();
		default:
			return null;
	}
}

export type FeatureState = FeatureDef & { on: boolean; ready: boolean | null; parentOff: boolean };

/** Para la página de Ajustes › Funciones */
export async function featureStates(): Promise<FeatureState[]> {
	const map = features();
	return Promise.all(FEATURES.map(async (f) => ({ ...f, on: map[f.id], ready: await ready(f.id), parentOff: !!f.parent && !map[f.parent] })));
}

/** ¿Puede Claude usar esta herramienta? (las de funciones apagadas, no) */
/** Con el cerebro, la memoria antigua no se ofrece: remember y recall siguen funcionando como alias */
const OLD_MEMORY = new Set(['remember', 'recall', 'update_note', 'forget']);

export function toolEnabled(name: string): boolean {
	const f = TOOL_FEATURE[name];
	if (f === 'cerebro') return features().cerebro && cerebroReady();
	if (OLD_MEMORY.has(name) && features().cerebro && cerebroReady()) return false;
	return !f || features()[f];
}
