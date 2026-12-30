<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import NewsPaper from '#lib/components/NewsPaper.svelte';
	import WidgetNote from '#lib/components/WidgetNote.svelte';
	import NewsBrief from '#lib/components/NewsBrief.svelte';
	import { page } from '$app/state';

	let { data } = $props();
	let cat = $state<'all' | 'actualidad' | 'ciber'>('all');
	let source = $state<string | null>(null);
	let briefOpen = $state(false);

	const all = $derived(data.items);
	const sources = $derived([...new Set(all.filter((n) => cat === 'all' || n.category === cat).map((n) => n.source))]);
	const items = $derived(all.filter((n) => (cat === 'all' || n.category === cat) && (!source || n.source === source)));
</script>

<svelte:head><title>Noticias · dash.</title></svelte:head>

<div class="head">
	<div class="filters">
		<button class="pill" aria-pressed={cat === 'all'} onclick={() => ((cat = 'all'), (source = null))}>Todo</button>
		<button class="pill" aria-pressed={cat === 'actualidad'} onclick={() => ((cat = 'actualidad'), (source = null))}>Actualidad</button>
		<button class="pill" aria-pressed={cat === 'ciber'} onclick={() => ((cat = 'ciber'), (source = null))}>Ciberseguridad</button>
		<span class="sep"></span>
		{#each sources as s}
			<button class="pill src" aria-pressed={source === s} onclick={() => (source = source === s ? null : s)}>{s}</button>
		{/each}
	</div>
	<div class="row">
		{#if page.data.flags?.claude}
			<button class="btn" class:btn-dark={briefOpen} onclick={() => (briefOpen = !briefOpen)} aria-pressed={briefOpen}>
				<Icon name="sparkle" size={16} />Resumen
			</button>
		{/if}
		<a class="btn btn-icon" href="/ajustes/noticias" aria-label="Fuentes"><Icon name="sliders" /></a>
	</div>
</div>

{#if briefOpen}
	<NewsBrief {cat} onclose={() => (briefOpen = false)} />
{/if}

{#if data.news.status === 'error'}
	<section class="card"><WidgetNote status="error" text={data.news.message} /></section>
{:else}
	<NewsPaper {items} total={items.length} />
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
	}
	.row {
		display: flex;
		gap: 8px;
		flex: none;
	}
	.filters {
		min-width: 0;
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
		align-items: center;
	}
	.sep {
		width: 1px;
		height: 24px;
		background: var(--line);
		margin: 0 6px;
		flex-shrink: 0;
	}
	.src {
		background: transparent;
		border: 1px solid var(--line);
	}

</style>
