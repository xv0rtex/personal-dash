<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { geoOn, locate, locateQuietly } from '#lib/geo.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { Weather } from '#lib/server/integrations/weather.ts';
	import type { Widget } from '#lib/server/cache.ts';

	let { weather }: { weather: Widget<Weather[]> } = $props();
	const main = $derived(weather.status === 'ok' ? weather.data[0] : null);

	// El sitio es un botón: la primera vez pide permiso y, desde entonces, se mira solo al abrir Hoy
	let on = $state(false);
	let busy = $state(false);
	async function find() {
		busy = true;
		try {
			await locate();
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			on = geoOn();
			busy = false;
		}
	}
	async function quiet() {
		if (await locateQuietly()) await invalidateAll();
		on = geoOn();
	}
	onMount(() => {
		on = geoOn();
		quiet();
	});
</script>

<svelte:document onvisibilitychange={quiet} />

<section class="card weather" aria-label="Tiempo">
	{#if weather.status === 'error'}
		<WidgetNote status="error" text={weather.message} />
	{:else if main}
		<Icon name={main.icon} size={44} stroke={1.6} />
		<div class="now">
			<button class="place small muted" class:busy onclick={find} disabled={busy} title={on ? 'Actualizar mi ubicación' : 'Usar mi ubicación'}>
				<Icon name="pin" size={14} /><span>{main.place}</span>
			</button>
			<span class="temp">{main.temp}°</span>
		</div>
		<div class="side small muted">
			<span class="sky">{main.label}</span>
			<span>Máx {main.max}° · Mín {main.min}°</span>
			<span>Lluvia {main.rainProb} %</span>
		</div>
	{/if}
</section>

<style>
	.weather {
		display: flex;
		align-items: center;
		gap: 18px;
	}
	.now {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}
	.place {
		display: inline-flex;
		align-items: center;
		align-self: flex-start;
		gap: 5px;
		max-width: 100%;
		min-height: 32px;
		margin: -6px 0;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
	}
	.place:hover {
		color: var(--ink);
	}
	.place.busy {
		opacity: 0.55;
	}
	.weather .place :global(svg) {
		width: 14px;
		height: 14px;
		flex-shrink: 0;
	}
	.sky::first-letter {
		text-transform: uppercase;
	}
	.sky {
		display: block;
	}
	.temp {
		font-size: 40px;
		font-weight: 500;
		letter-spacing: -0.03em;
		line-height: 1.1;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 4px;
		text-align: right;
	}
	@media (max-width: 899px) {
		.weather {
			padding: 16px 18px;
			border-radius: 26px;
			gap: 14px;
		}
		.weather > :global(svg) {
			width: 32px;
			height: 32px;
		}
		.temp {
			font-size: 32px;
		}
		.side {
			gap: 2px;
		}
	}
</style>
