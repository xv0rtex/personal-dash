<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	let name = $state('');
	let url = $state('');
	let category = $state<'actualidad' | 'ciber'>('ciber');

	const suggestions = [
		{ name: 'INCIBE-CERT', url: 'https://www.incibe.es/incibe-cert/alerta-temprana/avisos/feed', category: 'ciber' },
		{ name: 'Krebs on Security', url: 'https://krebsonsecurity.com/feed/', category: 'ciber' },
		{ name: 'SANS ISC', url: 'https://isc.sans.edu/rssfeed_full.xml', category: 'ciber' },
		{ name: 'elDiario.es', url: 'https://www.eldiario.es/rss/', category: 'actualidad' },
		{ name: 'Xataka', url: 'https://www.xataka.com/feedburner.xml', category: 'actualidad' }
	] as const;

	async function add(e?: SubmitEvent, preset?: (typeof suggestions)[number]) {
		e?.preventDefault();
		try {
			await api('/api/feeds', { body: preset ?? { name, url, category } });
			name = '';
			url = '';
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}
	async function toggle(id: number, enabled: boolean) {
		try {
			await api('/api/feeds', { method: 'PATCH', body: { id, enabled } });
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}
	async function remove(id: number) {
		try {
			await api('/api/feeds', { method: 'DELETE', body: { id } });
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}
	const missing = $derived(suggestions.filter((s) => !data.feeds.some((f) => f.url === s.url)));
</script>

<svelte:head><title>Fuentes · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Fuentes de noticias</h1>
		<p>Feeds RSS que se leen cada 15 minutos. Solo titulares: si te interesa, entras y lo lees.</p>
	</div>
</div>

<section class="card">
	{#each data.feeds as f (f.id)}
		<div class="row" class:off={!f.enabled}>
			<span class="tag" class:ciber={f.category === 'ciber'}>{f.category === 'ciber' ? 'Ciber' : 'Actualidad'}</span>
			<div class="info">
				<span class="name" translate="no">{f.name}</span>
				<span class="tiny muted url">{f.url}</span>
			</div>
			<label class="sw">
				<input type="checkbox" class="check" checked={!!f.enabled} onchange={(e) => toggle(f.id, e.currentTarget.checked)} />
				<span class="sr-only">Activa</span>
			</label>
			<button class="btn btn-icon btn-ghost" aria-label="Quitar {f.name}" onclick={() => remove(f.id)}><Icon name="trash" size={16} /></button>
		</div>
	{/each}
</section>

<form class="card add" onsubmit={(e) => add(e)}>
	<div class="field">
		<label for="fn">Nombre</label>
		<input id="fn" class="input" bind:value={name} required maxlength="60" />
	</div>
	<div class="field grow">
		<label for="fu">URL del feed</label>
		<input id="fu" class="input" type="url" bind:value={url} required placeholder="https://…/feed" />
	</div>
	<div class="seg" role="group" aria-label="Categoría">
		<button type="button" aria-pressed={category === 'actualidad'} onclick={() => (category = 'actualidad')}>Actualidad</button>
		<button type="button" aria-pressed={category === 'ciber'} onclick={() => (category = 'ciber')}>Ciber</button>
	</div>
	<button class="btn btn-dark">Añadir</button>
</form>

{#if missing.length}
	<section class="card">
		<div class="card-head"><h2 class="card-title">Sugerencias</h2></div>
		<div class="sugg">
			{#each missing as s}
				<button class="pill" onclick={() => add(undefined, s)}><Icon name="plus" size={14} />{s.name}</button>
			{/each}
		</div>
	</section>
{/if}

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 0;
	}
	.row + .row {
		border-top: 1px solid var(--line-soft);
	}
	.row.off {
		opacity: 0.5;
	}
	.tag {
		font-size: 12px;
		font-weight: 600;
		border-radius: 8px;
		padding: 5px 9px;
		background: var(--chip);
		width: 92px;
		text-align: center;
		flex-shrink: 0;
	}
	.tag.ciber {
		background: var(--hero);
		color: var(--accent);
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.name {
		font-weight: 600;
	}
	.url {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: flex-end;
	}
	.grow {
		flex: 1 1 260px;
	}
	.seg {
		height: 44px;
	}
	.sugg {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>
