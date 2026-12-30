// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { readFileSync } from 'node:fs';
import { config } from '#lib/server/config.ts';

let version = '';
try {
	version = (JSON.parse(readFileSync('package.json', 'utf8')) as { version?: string }).version ?? '';
} catch {
	/* sin package.json a mano */
}

// Las comprobaciones se piden desde la página (tardan unos segundos): así entra al momento
export const load = () => ({
	version,
	node: process.version,
	upSince: Date.now() - Math.round(process.uptime() * 1000),
	timezone: config.timezone
});
