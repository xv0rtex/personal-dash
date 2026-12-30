<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import type { FeatureId } from '#lib/features.ts';

	let { data } = $props();
	let busy = $state<FeatureId | null>(null);

	const groups = $derived(
		[...new Set(data.states.map((s) => s.group))].map((g) => ({ name: g, items: data.states.filter((s) => s.group === g) }))
	);
	const count = $derived(data.states.filter((s) => s.on).length);
	// Si llegas rebotado de una página apagada, se señala cuál
	const from = $derived(page.url.searchParams.get('apagada'));

	async function toggle(id: FeatureId, on: boolean) {
		busy = id;
		try {
			await api('/api/features', { method: 'PUT', body: { [id]: on } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = null;
		}
	}
</script>

<svelte:head><title>Funciones · Ajustes</title></svelte:head>

<section class="card">
	<h2>Funciones</h2>
	<p class="muted lead">
		Hoy, el calendario y el chat con Claude van siempre. Lo demás lo eliges tú: lo que apagues desaparece de la barra, de Hoy, de Ajustes y de lo que puede hacer
		Claude, y deja de trabajar en segundo plano. No se borra nada: al volver a encenderlo está como lo dejaste.
	</p>
	<p class="small muted">{count} de {data.states.length} encendidas. · <a href="/bienvenida">Ver la bienvenida otra vez</a></p>
</section>

{#each groups as g (g.name)}
	<section class="card">
		<h3>{g.name}</h3>
		<ul>
			{#each g.items as s (s.id)}
				<li class:sub={!!s.parent} class:flash={from === s.id}>
					<div class="what">
						<span class="name">{s.label}</span>
						<span class="small muted">{s.desc}</span>
						{#if s.parentOff}
							<span class="small note">Enciende antes «{data.states.find((x) => x.id === s.parent)?.label}».</span>
						{:else if s.on && s.ready === false}
							<span class="small note warn">Encendida, pero falta configurar {s.needs}.</span>
						{:else if !s.on && s.needs}
							<span class="small note">Necesita {s.needs}.</span>
						{/if}
					</div>
					<label class="switch">
						<input
							type="checkbox"
							checked={s.on}
							disabled={busy !== null || s.parentOff}
							onchange={(e) => toggle(s.id, e.currentTarget.checked)}
							aria-label="{s.on ? 'Apagar' : 'Encender'} {s.label}"
						/>
						<span class="track" aria-hidden="true"></span>
					</label>
				</li>
			{/each}
		</ul>
	</section>
{/each}

<style>
	section + section,
	section {
		margin-bottom: 16px;
	}
	h2 {
		margin: 0 0 6px;
		font-size: 20px;
	}
	h3 {
		margin: 0 0 4px;
		font-size: 15px;
	}
	.lead {
		margin: 0 0 8px;
		font-size: 14.5px;
		max-width: 68ch;
	}
	.small {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 12px 0;
	}
	li + li {
		border-top: 1px solid var(--line-soft);
	}
	li.sub {
		padding-left: 18px;
	}
	li.flash {
		background: var(--chip);
		border-radius: 12px;
		padding-inline: 12px;
		margin-inline: -12px;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.name {
		font-weight: 600;
		font-size: 15px;
	}
	.note {
		color: var(--muted);
	}
	.note.warn {
		color: var(--imp-ink, var(--danger-ink));
	}
	.switch {
		position: relative;
		flex: none;
		width: 44px;
		height: 26px;
		cursor: pointer;
	}
	.switch input {
		position: absolute;
		inset: 0;
		opacity: 0;
		margin: 0;
		cursor: pointer;
		z-index: 1;
		width: 100%;
		height: 100%;
	}
	.track {
		position: absolute;
		inset: 0;
		pointer-events: none;
		border-radius: 999px;
		background: var(--line);
		transition: background 0.15s;
	}
	.track::after {
		content: '';
		position: absolute;
		top: 3px;
		left: 3px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--card);
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.25);
		transition: transform 0.15s;
	}
	input:checked + .track {
		background: var(--ink);
	}
	input:checked + .track::after {
		transform: translateX(18px);
	}
	input:focus-visible + .track {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	input:disabled + .track {
		opacity: 0.45;
	}
</style>
