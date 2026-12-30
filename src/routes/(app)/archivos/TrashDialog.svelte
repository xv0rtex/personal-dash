<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { claudePath, fileDate, fileSize, KIND_ICON, parentOf, type Trashed } from '#lib/files.ts';
	import { restoreTrashed } from './ops.ts';

	let { close }: { close: () => void } = $props();
	let items = $state<Trashed[] | null>(null);
	let busy = $state<string | null>(null);
	let confirmAll = $state(false);

	async function load() {
		try {
			items = (await api<{ items: Trashed[] }>('/api/files?trash=1')).items;
		} catch (e) {
			ui.error(e);
			items = [];
		}
	}
	onMount(load);

	async function restore(t: Trashed) {
		busy = t.id;
		try {
			await restoreTrashed(t);
			items = items?.filter((x) => x.id !== t.id) ?? null;
		} catch (e) {
			ui.error(e);
		} finally {
			busy = null;
		}
	}

	async function purge(id?: string) {
		busy = id ?? 'all';
		try {
			await api('/api/files', { body: { op: 'purge', id } });
			items = id ? (items?.filter((x) => x.id !== id) ?? null) : [];
			confirmAll = false;
		} catch (e) {
			ui.error(e);
		} finally {
			busy = null;
		}
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && close()} />

<div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && close()}>
	<div class="card box" role="dialog" aria-modal="true" aria-labelledby="tr-title">
		<div class="top">
			<h2 id="tr-title">Papelera</h2>
			<button class="btn btn-icon btn-ghost" aria-label="Cerrar" onclick={close}><Icon name="close" /></button>
		</div>
		<p class="small muted lead">Lo que borras en Archivos (o lo que Claude reescribe) se guarda aquí 14 días.</p>
		{#if items === null}
			<div class="skeleton" style="height: 120px"></div>
		{:else if !items.length}
			<p class="empty small muted">Vacía.</p>
		{:else}
			<ul>
				{#each items as t (t.id)}
					<li>
						<span class="ico"><Icon name={KIND_ICON[t.kind]} size={16} /></span>
						<span class="what">
							<span class="n" translate="no">{t.name}</span>
							<span class="small muted">
								{t.why === 'reemplazado' ? 'Versión anterior' : 'Borrado'} {fileDate(t.at)} · {claudePath(parentOf(t.path))}{t.kind === 'dir' ? '' : ` · ${fileSize(t.size)}`}
							</span>
						</span>
						<button class="btn btn-sm btn-soft" disabled={!!busy} onclick={() => restore(t)}>{busy === t.id ? '…' : 'Recuperar'}</button>
						<button class="btn btn-sm btn-ghost x" aria-label="Borrar del todo {t.name}" title="Borrar del todo" disabled={!!busy} onclick={() => purge(t.id)}><Icon name="trash" size={15} /></button>
					</li>
				{/each}
			</ul>
			<div class="foot">
				{#if confirmAll}
					<span class="small">¿Seguro? No se puede deshacer.</span>
					<button class="btn btn-sm btn-ghost" onclick={() => (confirmAll = false)}>No</button>
					<button class="btn btn-sm btn-danger" disabled={!!busy} onclick={() => purge()}>Vaciar</button>
				{:else}
					<button class="btn btn-sm btn-ghost" onclick={() => (confirmAll = true)}>Vaciar la papelera</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.scrim {
		position: fixed;
		inset: 0;
		z-index: 80;
		background: rgb(14 15 18 / 0.45);
		display: grid;
		place-items: center;
		padding: 16px;
	}
	.box {
		width: min(560px, 100%);
		max-height: min(80vh, 720px);
		overflow: auto;
		padding: 20px;
		display: grid;
		gap: 10px;
		align-content: start;
		box-shadow: var(--shadow-pop);
	}
	.top {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		margin: 0;
		font-size: 18px;
	}
	.lead,
	.empty {
		margin: 0;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
	}
	li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 9px 0;
	}
	li + li {
		border-top: 1px solid var(--line-soft);
	}
	.ico {
		width: 32px;
		height: 32px;
		border-radius: 9px;
		background: var(--chip);
		display: grid;
		place-items: center;
		color: var(--muted);
		flex: none;
	}
	.what {
		flex: 1;
		min-width: 0;
		display: grid;
	}
	.what > span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.n {
		font-size: 14.5px;
		font-weight: 500;
	}
	.x {
		width: 36px;
		padding: 0;
	}
	.foot {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		gap: 8px;
	}
</style>
