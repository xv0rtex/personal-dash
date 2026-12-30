<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import '@fontsource-variable/geist';
	import '@fontsource-variable/geist-mono';
	import '@fontsource/instrument-serif/400.css';
	import '@fontsource/instrument-serif/400-italic.css';
	import '../app.css';
	import Toasts from '#lib/components/Toasts.svelte';
	import { onMount } from 'svelte';
	import { isLang, loadDict } from '#lib/i18n/index.ts';

	let { children } = $props();

	// Otro idioma elegido en Ajustes: se carga su diccionario y se traduce la página
	onMount(async () => {
		const lang = document.documentElement.lang;
		if (!isLang(lang) || lang === 'es') return;
		try {
			const dict = await loadDict(lang);
			if (dict) (await import('#lib/i18n/dom.ts')).startI18n(dict);
		} finally {
			document.documentElement.removeAttribute('data-i18n');
		}
	});
</script>

{@render children()}
<Toasts />
