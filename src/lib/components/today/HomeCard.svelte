<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import WidgetNote from '../WidgetNote.svelte';
	import HomeGrid from '../HomeGrid.svelte';
	import type { HaEntity } from '#lib/server/integrations/homeassistant.ts';
	import type { Widget } from '#lib/server/cache.ts';

	let { home, wide = false }: { home: Widget<HaEntity[]>; wide?: boolean } = $props();
</script>

<section class="card" class:wide aria-label="Casa">
	<div class="card-head">
		<h2 class="card-title"><a href="/casa">Casa</a></h2>
	</div>
	{#if home.status === 'off'}
		<WidgetNote status="off" text={home.hint} />
	{:else if home.status === 'error'}
		<WidgetNote status="error" text={home.message} />
	{:else if home.data.length === 0}
		<WidgetNote status="off" text="Elige qué entidades ver con HA_ENTITIES en el .env." />
	{:else}
		<HomeGrid entities={home.data.slice(0, 4)} />
	{/if}
</section>

<style>
	/* Ancha (debajo de Noticias): las 4 en una fila */
	@media (min-width: 721px) {
		.wide :global(.grid) {
			grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
		}
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
</style>
