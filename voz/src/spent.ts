// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo gastado, al dashboard (Ajustes › Consumo). Si no contesta (se está actualizando, un corte de red),
// se guarda en un archivo y se vuelve a intentar: que no se pierda nada.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';
import { callDash } from './dash.js';

type Entry = { source: string; ref: string; events: Record<string, unknown>[]; key: string; at: number };

const file = () => join(config.dataDir, 'consumo-pendiente.json');
const KEEP_MS = 7 * 86_400_000;
const RETRY_MS = Number(process.env.USAGE_RETRY_MS) || 5 * 60_000; // la variable, solo para pruebas
let pending: Entry[] | null = null;
let sending = false;
let timer: NodeJS.Timeout | null = null;

function load(): Entry[] {
	if (pending) return pending;
	try {
		const p = JSON.parse(readFileSync(file(), 'utf8'));
		pending = Array.isArray(p) ? p : [];
	} catch {
		pending = [];
	}
	return pending;
}

function save() {
	try {
		mkdirSync(config.dataDir, { recursive: true });
		writeFileSync(`${file()}.tmp`, JSON.stringify(load()));
		renameSync(`${file()}.tmp`, file());
	} catch (e) {
		console.warn('[consumo] no pude guardar lo pendiente:', e instanceof Error ? e.message : e);
	}
}

async function flush() {
	if (sending) return;
	sending = true;
	if (timer) clearTimeout(timer);
	timer = null;
	try {
		pending = load().filter((e) => Date.now() - e.at < KEEP_MS);
		while (pending.length) {
			const e = pending[0];
			// La clave evita apuntarlo dos veces si llegó pero se perdió la respuesta
			await callDash('log_usage', { source: e.source, ref: e.ref, events: e.events, key: e.key }, 10_000);
			pending.shift();
			save();
		}
	} catch (e) {
		console.warn(`[consumo] no pude apuntar el consumo en el dashboard, lo reintento luego (${load().length} pendientes):`, e instanceof Error ? e.message : e);
		timer = setTimeout(() => void flush(), RETRY_MS);
		timer.unref();
	} finally {
		sending = false;
	}
}

export function logUsage(source: string, ref: string, events: Record<string, unknown>[]) {
	if (!events.length) return;
	load().push({ source, ref, events, key: randomBytes(9).toString('hex'), at: Date.now() });
	save();
	void flush();
}

/** Al arrancar: lo que quedó pendiente de la última vez */
export const startUsage = () => void flush();
