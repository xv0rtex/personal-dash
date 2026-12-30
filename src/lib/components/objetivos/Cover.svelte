<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// La portada del libro o la peli o, si no la hay, una portada tipográfica: título y autor sobre un color
	import { coverOf } from '#lib/covers.ts';

	let { title, author = '', poster = null, photo = null, thumb = false, small: light = false }: { title: string; author?: string | null; poster?: string | null; /** Una foto aún sin subir (data:) */ photo?: string | null; thumb?: boolean; /** La imagen pequeña, para tiras de portadas */ small?: boolean } = $props();
	// Si no carga, se queda la tipográfica
	let broken = $state<string | null>(null);
	const img = $derived(poster && poster !== broken ? poster : null);
	// Con onerror en la etiqueta, el servidor lo escribiría en línea y la CSP lo bloquea
	const watch = (file: string) => (el: HTMLImageElement) => {
		const fail = () => (broken = file);
		if (el.complete && !el.naturalWidth && el.currentSrc) fail();
		el.addEventListener('error', fail);
		return () => el.removeEventListener('error', fail);
	};
	const c = $derived(coverOf(title));
	// Un título largo o con una palabra muy larga, en letra más pequeña
	const long = $derived(title.length > 34 || title.split(/\s+/).some((w) => w.length > 11));
</script>

<span class="cover" class:small={long} class:thumb style:background={c.bg} style:color={c.ink} translate="no">
	{#if !thumb}<b>{title}</b><span>{author ?? ''}</span>{/if}
	{#if photo}<img src={photo} alt= />{:else if img}<img src="/api/ocio/caratula?f={encodeURIComponent(img)}{thumb || light ? '&s=1' : ''}" alt="" loading="lazy" decoding="async" {@attach watch(img)} />{/if}
</span>

<style>
	.cover {
		position: relative;
		container-type: inline-size;
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 8px;
		width: 100%;
		aspect-ratio: 2 / 3;
		border-radius: 10px;
		padding: 9%;
		overflow: hidden;
		text-align: left;
	}
	.thumb {
		flex: none;
		width: 40px;
		padding: 0;
		border-radius: 6px;
	}
	img {
		position: absolute;
		/* Un píxel de más: que no asome el color de debajo por el borde */
		inset: -1px;
		width: calc(100% + 2px);
		height: calc(100% + 2px);
		max-width: none;
		object-fit: cover;
	}
	b {
		font-family: var(--font-serif);
		font-weight: 400;
		font-size: clamp(17px, 17cqi, 32px);
		line-height: 1.02;
		letter-spacing: -0.01em;
		overflow-wrap: break-word;
		hyphens: auto;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 6;
		line-clamp: 6;
		overflow: hidden;
	}
	.small b {
		font-size: clamp(14px, 13.5cqi, 25px);
	}
	span span {
		font-size: clamp(11px, 8cqi, 14px);
		line-height: 1.3;
	}
</style>
