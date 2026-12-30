<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import WidgetNote from '../WidgetNote.svelte';
	import NewsList from '../NewsList.svelte';
	import NewsBrief from '../NewsBrief.svelte';
	import Icon from '../Icon.svelte';
	import { tick } from 'svelte';
	import type { NewsItem } from '#lib/server/integrations/news.ts';
	import type { Widget } from '#lib/server/cache.ts';

	let { news, ai = false, fill = false }: { news: Widget<{ items: NewsItem[]; failed: string[] }>; ai?: boolean; fill?: boolean } = $props();

	// En Hoy, al lado de la columna de Gastos/Homelab/Casa: tantos titulares como quepan enteros (sin huecos)
	const BASE = 6;
	let box: HTMLDivElement | undefined = $state();
	let fit = $state<number | null>(BASE);
	let wide = $state(false);
	async function measure() {
		if (!box || !fill || !wide) {
			fit = BASE;
			return;
		}
		fit = null; // pinta todos para medir
		await tick();
		const h = box.clientHeight;
		const lis = [...box.querySelectorAll('li')];
		let n = 0;
		for (const li of lis) {
			if (li.offsetTop + li.offsetHeight > h + 1) break;
			n++;
		}
		fit = Math.max(BASE, n);
	}
	$effect(() => {
		if (!fill || !box) return;
		const mq = window.matchMedia('(min-width: 1101px)');
		const onMq = () => {
			wide = mq.matches;
			measure();
		};
		onMq();
		mq.addEventListener('change', onMq);
		const ro = new ResizeObserver(() => measure());
		ro.observe(box);
		return () => {
			mq.removeEventListener('change', onMq);
			ro.disconnect();
		};
	});
	// Al cambiar de filtro o abrir el resumen, se vuelve a medir
	$effect(() => {
		void filter;
		void briefOpen;
		void items.length;
		if (fill) measure();
	});
	let filter = $state<'all' | 'actualidad' | 'ciber'>('all');
	let briefOpen = $state(false);

	const items = $derived(
		news.status === 'ok'
			? filter === 'all'
				? interleave(news.data.items)
				: news.data.items.filter((n) => n.category === filter)
			: []
	);

	// Mezcla una de actualidad y una de ciber para que "Todo" esté equilibrado
	function interleave(list: NewsItem[]) {
		const a = list.filter((n) => n.category !== 'ciber');
		const c = list.filter((n) => n.category === 'ciber');
		const out: NewsItem[] = [];
		for (let i = 0; out.length < list.length && i < list.length; i++) {
			if (c[i]) out.push(c[i]);
			if (a[i]) out.push(a[i]);
		}
		return out;
	}
</script>

<section class="card" aria-label="Noticias">
	<div class="card-head wrap">
		<h2 class="card-title"><a href="/noticias">Noticias</a></h2>
		<div class="filters">
			<button class="pill" aria-pressed={filter === 'all'} onclick={() => (filter = 'all')}>Todo</button>
			<button class="pill" aria-pressed={filter === 'actualidad'} onclick={() => (filter = 'actualidad')}>Actualidad</button>
			<button class="pill" aria-pressed={filter === 'ciber'} onclick={() => (filter = 'ciber')}>Ciberseguridad</button>
		</div>
		{#if ai && news.status === 'ok'}
			<button class="pill brief-btn" aria-pressed={briefOpen} onclick={() => (briefOpen = !briefOpen)}><Icon name="sparkle" size={14} />Resumen</button>
		{/if}
	</div>
	{#if briefOpen}
		<div class="brief-wrap"><NewsBrief cat={filter} onclose={() => (briefOpen = false)} /></div>
	{/if}
	{#if news.status === 'error'}
		<WidgetNote status="error" text={news.message} />
	{:else if news.status === 'ok'}
		{#if items.length === 0}
			<WidgetNote status="off" text="No hay titulares. Revisa las fuentes." href="/ajustes/noticias" />
		{:else}
			<div class="list-box" class:fill={fill && wide} bind:this={box}>
				<div class="list-in"><NewsList items={fit === null ? items : items.slice(0, fit)} /></div>
			</div>
		{/if}
		{#if news.data.failed.length}
			<p class="tiny muted fail">Sin respuesta: {news.data.failed.join(', ')}</p>
		{/if}
	{/if}
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
	}
	.list-box.fill {
		flex: 1;
		position: relative;
		min-height: 380px;
	}
	.list-box.fill .list-in {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}
	.wrap {
		flex-wrap: wrap;
		margin-bottom: 8px;
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
	.filters {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.fail {
		margin: 8px 0 0;
	}
	.filters {
		margin-left: auto;
	}
	.brief-btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
		margin-left: -6px;
	}
	.brief-wrap {
		margin-bottom: 12px;
	}
	@media (max-width: 720px) {
		/* en el móvil: «Noticias» y Resumen arriba; los filtros, en su fila */
		.brief-btn {
			order: 1;
			margin-left: auto;
			padding: 6px 12px;
			font-size: 12px;
		}
		.filters {
			order: 2;
			flex-basis: 100%;
			margin-left: 0;
		}
		.filters .pill {
			padding: 6px 12px;
			font-size: 12px;
		}
	}
</style>
