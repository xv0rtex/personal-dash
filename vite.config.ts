// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { demoBase, demoBuild, demoPages } from './demo/pages/vite.mjs';

export default defineConfig({
	plugins: [
		demoPages(),
		sveltekit({
			compilerOptions: {
				// Fuerza runes en el proyecto (no en librerías). Se puede quitar en Svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			// Solo la demo de GitHub Pages: sin service worker y, si no hay dominio propio, en una carpeta
			...(demoBuild ? { serviceWorker: { register: false } } : {}),
			...(demoBase ? { paths: { base: demoBase as `/${string}` } } : {}),
			// CSP estricta: solo recursos propios. Los scripts inline de SvelteKit llevan hash/nonce.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'manifest-src': ['self'],
					'worker-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['none'],
					'form-action': ['self'],
					'frame-ancestors': ['none']
				}
			}
		})
	]
});
