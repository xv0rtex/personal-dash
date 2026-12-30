<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { LANGS } from '#lib/i18n/index.ts';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { api } from '#lib/api.ts';
	import { geoOff, geoOn, locate } from '#lib/geo.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();

	const ACCENTS = [
		{ hex: '#D4F23C', name: 'Lima' },
		{ hex: '#9EE6FF', name: 'Celeste' },
		{ hex: '#FFB4A2', name: 'Coral' },
		{ hex: '#C9B8FF', name: 'Lila' }
	];
	const THEMES = [
		{ id: 'system', label: 'Automático' },
		{ id: 'light', label: 'Claro' },
		{ id: 'dark', label: 'Oscuro' }
	];

	// La ubicación para el tiempo se activa en cada dispositivo
	let geo = $state(false);
	let locating = $state(false);
	async function toggleGeo() {
		locating = true;
		try {
			if (geo) await geoOff();
			else await locate();
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			geo = geoOn();
			locating = false;
		}
	}

	onMount(() => {
		geo = geoOn();
		if (page.url.searchParams.get('google') === 'ok') ui.toast('Google Calendar conectado');
	});

	// El idioma se aplica al recargar: la web se traduce entera en el navegador
	async function setLang(lang: string) {
		if (lang === data.lang) return;
		try {
			await api('/api/prefs', { method: 'PUT', body: { lang } });
			location.reload();
		} catch (e) {
			ui.error(e);
		}
	}

	async function setPref(p: { theme?: string; accent?: string }) {
		try {
			await api('/api/prefs', { method: 'PUT', body: p });
			if (p.theme) document.documentElement.dataset.theme = p.theme;
			if (p.accent) document.documentElement.style.setProperty('--accent', p.accent);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function disconnectGoogle() {
		try {
			await api('/api/google/disconnect', { body: {} });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
</script>

<svelte:head><title>Integraciones · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Integraciones</h1>
		<p>Las credenciales viven en el <span class="mono">.env</span> del servidor, nunca en el navegador. Aquí ves qué está conectado.</p>
	</div>
</div>

<section class="card">
	{#each data.items as it}
		<div class="row">
			<span class="state" class:ok={it.ok}></span>
			<div class="info">
				<span class="name">{it.name}</span>
				<span class="small muted">{it.detail}</span>
			</div>
			{#if it.id === 'google' && it.configured}
				{#if it.ok}
					<button class="btn btn-sm" onclick={disconnectGoogle}>Desconectar</button>
				{:else}
					<a class="btn btn-sm btn-dark" href="/api/google/connect" data-sveltekit-reload>Conectar</a>
				{/if}
			{:else if it.id === 'weather'}
				<button class="btn btn-sm" onclick={toggleGeo} disabled={locating}>{geo ? 'Dejar de usar mi ubicación' : 'Usar mi ubicación'}</button>
			{:else}
				<span class="badge" class:badge-accent={it.ok}>{it.ok ? 'Activo' : 'Sin configurar'}</span>
			{/if}
		</div>
	{/each}
</section>

<section class="card look">
	<div class="card-head"><h2 class="card-title">Aspecto</h2></div>
	<div class="field">
		<span class="label">Tema</span>
		<div class="seg" role="group" aria-label="Tema">
			{#each THEMES as t}
				<button aria-pressed={data.theme === t.id} onclick={() => setPref({ theme: t.id })}>{t.label}</button>
			{/each}
		</div>
	</div>
	<div class="field">
		<span class="label">Idioma</span>
		<div class="seg" role="group" aria-label="Idioma" translate="no">
			{#each LANGS as l (l.id)}
				<button aria-pressed={data.lang === l.id} onclick={() => setLang(l.id)}>{l.label}</button>
			{/each}
		</div>
	</div>
	<div class="field">
		<span class="label">Color de acento</span>
		<div class="swatches">
			{#each ACCENTS as a}
				<button class="sw" style="background: {a.hex}" aria-pressed={data.accent.toUpperCase() === a.hex} aria-label={a.name} onclick={() => setPref({ accent: a.hex })}></button>
			{/each}
		</div>
	</div>
</section>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px 0;
	}
	.row + .row {
		border-top: 1px solid var(--line-soft);
	}
	.state {
		width: 10px;
		height: 10px;
		border-radius: 9px;
		background: var(--dash);
		flex-shrink: 0;
	}
	.state.ok {
		background: var(--ok);
		box-shadow: 0 0 0 4px color-mix(in srgb, var(--ok) 18%, transparent);
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.info .small {
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
	}
	.look {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.look .card-head {
		margin: 0;
	}
	.swatches {
		display: flex;
		gap: 10px;
	}
	.sw {
		width: 48px;
		height: 48px;
		border-radius: 14px;
		border: 2px solid transparent;
	}
	.sw[aria-pressed='true'] {
		border-color: var(--ink);
		box-shadow: inset 0 0 0 3px var(--card);
	}
</style>
