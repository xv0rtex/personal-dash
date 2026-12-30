// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La demo de GitHub Pages vive en una carpeta (usuario.github.io/repo), salvo con dominio propio
// (DEMO_BASE=/), y la app está escrita para la raíz de un dominio. En vez de llenar el código de prefijos, se ajusta aquí al compilar, y solo
// cuando hay DEMO_BASE: una instalación normal no pasa por aquí.
export const demoBuild = !!process.env.DEMO_BASE;
export const demoBase = demoBuild && process.env.DEMO_BASE !== '/' ? process.env.DEMO_BASE : '';

/** @returns {import('vite').Plugin} */
export function demoPages() {
	return {
		name: 'demo-pages',
		enforce: 'pre',
		transform(code, id) {
			const file = id.split('?')[0];
			if (!demoBase || !file.includes('/src/') || file.includes('node_modules') || file.endsWith('demo-nav.ts')) return;
			let out = code;
			if (/\.(svelte|ts)$/.test(file) && !file.includes('/server/')) out = out.replaceAll("from '$app/navigation'", "from '#lib/demo-nav.ts'");
			if (file.endsWith('.svelte')) out = out.replaceAll('page.url.pathname', `(page.url.pathname.slice(${demoBase.length}) || '/')`);
			if (file.endsWith('hooks.server.ts')) out = out.replace('const { pathname } = event.url;', `const pathname = event.url.pathname.slice(${demoBase.length}) || '/';`);
			return out === code ? undefined : { code: out, map: null };
		}
	};
}
