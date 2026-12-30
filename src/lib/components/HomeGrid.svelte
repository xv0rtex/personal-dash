<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import type { HaEntity } from '#lib/server/integrations/homeassistant.ts';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { entities, cols = 2 }: { entities: HaEntity[]; cols?: number } = $props();
	let busy = $state<string | null>(null);
	// Estado mostrado mientras HA confirma el cambio (y el que confirma)
	let local = $state<Record<string, HaEntity>>({});
	$effect(() => {
		entities;
		local = {};
	});
	const view = (e: HaEntity) => local[e.entityId] ?? e;

	async function toggle(e0: HaEntity) {
		const e = view(e0);
		if (!e.actionable || busy === e.entityId) return;
		const scene = e.domain === 'scene' || e.domain === 'script';
		const want = !e.on;
		busy = e.entityId;
		if (!scene) local[e.entityId] = { ...e, on: want, display: want ? 'Encendido' : 'Apagado' };
		try {
			const r = await api<{ entity: HaEntity | null }>('/api/home/toggle', { body: { entityId: e.entityId, on: want } });
			if (scene) ui.toast(`${e.name} ejecutada`);
			else if (r.entity) {
				local[e.entityId] = r.entity;
				if (r.entity.on !== want) ui.toast(`${e.name} no ha respondido todavía`, 'error');
			}
			invalidateAll();
		} catch (err) {
			delete local[e.entityId];
			ui.error(err);
		} finally {
			busy = null;
		}
	}
</script>

<div class="grid" style="--cols: {cols}">
	{#each entities.map(view) as e (e.entityId)}
		{#if e.actionable}
			<button class="tile" class:on={e.on} class:busy={busy === e.entityId} onclick={() => toggle(e)} aria-pressed={e.on}>
				<span class="n" translate="no">{e.name}</span>
				<span class="v">{e.display}</span>
			</button>
		{:else}
			<div class="tile">
				<span class="n" translate="no">{e.name}</span>
				<span class="v">{e.display}</span>
			</div>
		{/if}
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(var(--cols), minmax(0, 1fr));
		gap: 10px;
	}
	.tile {
		text-align: left;
		border: 0;
		border-radius: 16px;
		padding: 14px;
		background: var(--chip);
		color: var(--ink);
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
		transition:
			background 0.2s,
			transform 0.12s;
	}
	button.tile:active {
		transform: scale(0.97);
	}
	.tile.on {
		background: var(--pop-bg);
		color: var(--pop-text);
	}
	.tile.busy {
		opacity: 0.6;
	}
	.n {
		font-size: 13px;
		opacity: 0.7;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.v {
		font-size: 15px;
		font-weight: 600;
	}
</style>
