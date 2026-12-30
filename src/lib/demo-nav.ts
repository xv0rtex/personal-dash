// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Solo para la demo estática (DEMO_BASE, ver demo/pages): goto('/x') con la carpeta en la que se publica.
import { goto as go } from '$app/navigation';
import { resolve } from '$app/paths';
export * from '$app/navigation';

const base = resolve('/(app)').replace(/\/$/, '');

export const goto: typeof go = (url, opts) =>
	go(typeof url === 'string' && url.startsWith('/') && !url.startsWith(`${base}/`) ? base + url : url, opts);
