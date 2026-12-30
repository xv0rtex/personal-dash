<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import DateField from '#lib/components/DateField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { longDate, todayISO } from '#lib/time.ts';

	let { data } = $props();
	let label = $state('');
	let date = $state('');

	async function add(e: SubmitEvent) {
		e.preventDefault();
		try {
			await api('/api/countdowns', { body: { label, date } });
			label = '';
			date = '';
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}
	async function remove(id: number) {
		try {
			await api('/api/countdowns', { method: 'DELETE', body: { id } });
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}
</script>

<svelte:head><title>Cuentas atrás · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Cuentas atrás</h1>
		<p>Exámenes, entregas, viajes… Las más cercanas salen en Hoy y las de menos de una semana se resaltan.</p>
	</div>
</div>

<form class="card add" onsubmit={add}>
	<div class="field grow">
		<label for="cl">Qué</label>
		<input id="cl" class="input" bind:value={label} required maxlength="60" placeholder="Boda de Ana" />
	</div>
	<div class="field">
		<label for="cd">Cuándo</label>
		<DateField id="cd" class="input" bind:value={date} min={todayISO()} required />
	</div>
	<button class="btn btn-dark">Añadir</button>
</form>

<section class="card">
	{#each data.items as c (c.id)}
		<div class="row" class:past={c.days < 0}>
			<span class="serif n">{c.days < 0 ? '—' : c.days}</span>
			<div class="info">
				<span class="name" translate="no">{c.label}</span>
				<span class="small muted">{longDate(c.date)}{c.days < 0 ? ' · pasada' : ''}</span>
			</div>
			<button class="btn btn-icon btn-ghost" aria-label="Quitar {c.label}" onclick={() => remove(c.id)}><Icon name="trash" size={16} /></button>
		</div>
	{:else}
		<p class="muted">Aún no hay ninguna.</p>
	{/each}
</section>

<style>
	.add {
		display: flex;
		gap: 12px;
		align-items: flex-end;
		flex-wrap: wrap;
	}
	.grow {
		flex: 1 1 240px;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 12px 0;
	}
	.row + .row {
		border-top: 1px solid var(--line-soft);
	}
	.row.past {
		opacity: 0.5;
	}
	.n {
		font-size: 40px;
		width: 64px;
		line-height: 1;
	}
	.info {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.name {
		font-weight: 600;
	}
</style>
