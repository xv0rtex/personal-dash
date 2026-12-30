<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Las listas de recordatorios: nombre, cuál es la de por defecto, crear y borrar (Ajustes › Avisos)
	import { invalidateAll } from '$app/navigation';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	type List = { id: string; name: string; total: number };
	let { lists, byDefault, pending }: { lists: List[]; byDefault: string | null; pending: string | null } = $props();

	let draft = $state('');
	let busy = $state(false);
	let deleting = $state<string | null>(null);

	async function send(method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, done: string) {
		busy = true;
		try {
			await api('/api/todos/lists', { method, body });
			ui.toast(done);
			return true;
		} catch (e) {
			ui.error(e);
			return false;
		} finally {
			await invalidateAll();
			busy = false;
		}
	}
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (draft.trim() && (await send('POST', { name: draft.trim() }, 'Lista creada'))) draft = '';
	}
	async function rename(l: List, el: HTMLInputElement) {
		const name = el.value.trim();
		if (name === l.name) return;
		if (!name || !(await send('PATCH', { id: l.id, name }, 'Nombre cambiado'))) el.value = l.name;
	}
	async function remove(l: List) {
		if (l.total && deleting !== l.id) {
			deleting = l.id;
			return;
		}
		deleting = null;
		await send('DELETE', { id: l.id }, 'Lista borrada');
	}
</script>

<section class="card" id="listas" aria-label="Listas de recordatorios">
	<h2 class="card-title">Tus listas</h2>
	<p class="small muted lead">Lo que apuntes sin decir en cuál va a la lista por defecto. Toca un nombre para cambiarlo.</p>

	{#if pending !== null}
		<div class="pending small" role="status">
			<p><b>Falta traer recordatorios de Home Assistant.</b> Lo intento cada minuto y allí no se borra nada.</p>
			{#if pending}<p class="muted">{pending}</p>{/if}
			<button class="btn btn-soft btn-sm" onclick={() => send('PATCH', { skipImport: true }, 'Vale, no lo intento más')} disabled={busy}>No traer lo que falta</button>
		</div>
	{/if}

	<ul>
		{#each lists as l (l.id)}
			<li>
				{#if deleting === l.id}
					<span class="ask small">{l.total === 1 ? `¿Borrar «${l.name}» y su recordatorio?` : `¿Borrar «${l.name}» y sus ${l.total} recordatorios?`}</span>
					<button class="btn btn-ghost btn-sm" onclick={() => (deleting = null)}>No</button>
					<button class="btn btn-danger btn-sm" onclick={() => remove(l)} disabled={busy}>Borrar</button>
				{:else}
					<input value={l.name} maxlength="60" aria-label="Nombre de la lista" translate="no" onchange={(e) => rename(l, e.currentTarget)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
					{#if l.id === byDefault}
						<span class="tag tiny">Por defecto</span>
					{:else}
						<button class="btn btn-ghost btn-sm" onclick={() => send('PATCH', { id: l.id, default: true }, 'Lista por defecto cambiada')} disabled={busy}>Usar por defecto</button>
					{/if}
					{#if lists.length > 1}
						<button class="btn btn-icon btn-ghost btn-sm" onclick={() => remove(l)} disabled={busy} aria-label="Borrar la lista {l.name}"><Icon name="trash" size={15} /></button>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>

	<form onsubmit={add}>
		<input class="input" bind:value={draft} maxlength="60" placeholder="Lista nueva" aria-label="Nombre de la lista nueva" autocomplete="off" />
		<button class="btn btn-dark" disabled={busy || !draft.trim()}><Icon name="plus" size={16} />Crear</button>
	</form>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.card-title {
		margin: 0;
	}
	.lead {
		margin: -6px 0 0;
		line-height: 1.5;
	}
	.pending {
		display: grid;
		justify-items: start;
		gap: 8px;
		padding: 14px 16px;
		border-radius: 16px;
		background: var(--chip);
		line-height: 1.45;
	}
	.pending p {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.pending .btn {
		background: var(--card);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 52px;
		border-bottom: 1px solid var(--line-soft);
	}
	li input {
		flex: 1;
		min-width: 0;
		height: 38px;
		margin-left: -10px;
		padding: 0 10px;
		border: 1px solid transparent;
		border-radius: 10px;
		background: transparent;
		color: inherit;
		font: inherit;
		font-size: 15px;
		text-overflow: ellipsis;
	}
	li input:hover {
		background: var(--chip);
	}
	li input:focus {
		outline: 0;
		border-color: var(--ink);
	}
	.ask {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.tag {
		padding: 4px 10px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
		white-space: nowrap;
	}
	form {
		display: flex;
		gap: 8px;
	}
	form .input {
		flex: 1;
		min-width: 0;
	}
</style>
