<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { TodoList } from '#lib/server/reminders.ts';
	import type { Widget } from '#lib/server/cache.ts';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { daysBetween, shortDate } from '#lib/time.ts';

	let { todos, today, full = false }: { todos: Widget<TodoList[]>; today: string; full?: boolean } = $props();

	let tab = $state<string | null>(null);
	let showDone = $state(false);
	let draft = $state('');
	let adding = $state(false);
	// Estado optimista: uid -> completado
	let pending = $state<Record<string, boolean>>({});

	const lists = $derived(todos.status === 'ok' ? todos.data : []);
	const current = $derived(lists.find((l) => l.entityId === tab) ?? lists[0]);
	const done = (i: { uid: string; status: string }) => pending[i.uid] ?? i.status === 'completed';
	const open = $derived(current ? current.items.filter((i) => !done(i)) : []);
	const closed = $derived(current ? current.items.filter((i) => done(i)) : []);
	const openCount = (l: TodoList) => l.items.filter((i) => !done(i)).length;

	function dueLabel(due: string | null) {
		if (!due) return { text: '', late: false };
		const d = due.slice(0, 10);
		const diff = daysBetween(today, d);
		const time = due.length > 10 ? ` ${due.slice(11, 16)}` : '';
		if (diff === 0) return { text: 'hoy' + time, late: false };
		if (diff === 1) return { text: 'mañana' + time, late: false };
		if (diff === -1) return { text: 'ayer', late: true };
		if (diff < 0) return { text: shortDate(d), late: true };
		return { text: shortDate(d), late: false };
	}

	async function toggle(list: string, uid: string, value: boolean) {
		pending[uid] = value;
		try {
			await api('/api/todos', { method: 'PATCH', body: { list, uid, done: value } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			delete pending[uid];
		}
	}

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (!draft.trim() || !current) return;
		adding = true;
		try {
			await api('/api/todos', { body: { summary: draft.trim(), list: current.entityId } });
			draft = '';
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			adding = false;
		}
	}

	async function remove(list: string, uid: string) {
		try {
			await api('/api/todos', { method: 'DELETE', body: { list, uid } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const refs = $derived(lists.map((l) => ({ id: l.entityId, name: l.name })));
	function edit(list: string, item: TodoList['items'][number]) {
		ui.todoDialog = { mode: 'edit', lists: refs, list, item };
	}
	function withAlert() {
		ui.todoDialog = { mode: 'new', lists: refs, list: current?.entityId, summary: draft.trim() };
		draft = '';
	}

	const limit = $derived(full ? 999 : 6);
</script>

<section class="card todos" aria-label="Recordatorios">
	<div class="card-head">
		<h2 class="card-title">Recordatorios</h2>
		{#if full}<a class="tiny muted" href="/ajustes/avisos#listas">Editar listas</a>{/if}
	</div>

	{#if todos.status === 'off'}
		<WidgetNote status="off" text={todos.hint} />
	{:else if todos.status === 'error'}
		<WidgetNote status="error" text={todos.message} />
	{:else if lists.length === 0}
		<WidgetNote status="off" text="Aún no tienes ninguna lista." />
		<div><a class="btn btn-soft btn-sm" href="/ajustes/avisos#listas"><Icon name="plus" size={14} />Crear una lista</a></div>
	{:else if current}
		<div class="tabs">
			{#each lists as l (l.entityId)}
				<button class="pill" aria-pressed={l.entityId === current.entityId} onclick={() => (tab = l.entityId)}>
					<span translate="no">{l.name}</span> · {openCount(l)}
				</button>
			{/each}
		</div>

		<ul class="items">
			{#each open.slice(0, limit) as i (i.uid)}
				{@const due = dueLabel(i.due)}
				<li>
					<input type="checkbox" class="check" checked={false} onchange={() => toggle(current.entityId, i.uid, true)} aria-label="Hecho: {i.summary}" />
					<button class="txt open" onclick={() => edit(current.entityId, i)} translate="no">{i.summary}</button>
					{#if due.text}<span class="due" class:late={due.late}>{#if i.due && i.due.length > 10}<Icon name="bell" size={12} />{/if}{due.text}</span>{/if}
					{#if full}
						<button class="del" aria-label="Eliminar {i.summary}" onclick={() => remove(current.entityId, i.uid)}><Icon name="trash" size={15} /></button>
					{/if}
				</li>
			{:else}
				<li class="clear serif">Todo hecho</li>
			{/each}
			{#if open.length > limit}
				<li class="more"><a href="/casa#recordatorios">{open.length - limit} más</a></li>
			{/if}
			{#if showDone}
				{#each closed.slice(0, full ? 50 : 5) as i (i.uid)}
					<li class="done">
						<label>
							<input type="checkbox" class="check" checked={true} onchange={() => toggle(current.entityId, i.uid, false)} />
							<span class="txt" translate="no">{i.summary}</span>
						</label>
						{#if full}
							<button class="del" aria-label="Eliminar {i.summary}" onclick={() => remove(current.entityId, i.uid)}><Icon name="trash" size={15} /></button>
						{/if}
					</li>
				{/each}
			{/if}
		</ul>

		<form class="add" onsubmit={add}>
			<label class="sr-only" for="add-{current.entityId}">Nuevo en {current.name}</label>
			<Icon name="plus" size={16} />
			<input id="add-{current.entityId}" bind:value={draft} placeholder="Añadir a {current.name}" disabled={adding} autocomplete="off" />
			<button type="button" class="bell" onclick={withAlert} aria-label="Añadir con aviso" title="Añadir con aviso"><Icon name="bell" size={16} /></button>
			{#if closed.length}
				<button type="button" class="toggle-done" onclick={() => (showDone = !showDone)}>
					{showDone ? 'Ocultar hechos' : `Hechos · ${closed.length}`}
				</button>
			{/if}
		</form>
	{/if}
</section>

<style>
	.todos {
		display: flex;
		flex-direction: column;
	}
	.tabs {
		display: flex;
		gap: 6px;
		overflow-x: auto;
		scrollbar-width: none;
		margin-bottom: 6px;
	}
	.items {
		list-style: none;
		margin: 0;
		padding: 0;
		flex: 1;
	}
	.items li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 48px;
		border-bottom: 1px solid var(--line-soft);
	}
	label {
		flex: 1;
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		cursor: pointer;
		min-width: 0;
	}
	.txt {
		font-size: 14px;
		overflow-wrap: anywhere;
	}
	.open {
		flex: 1;
		min-width: 0;
		border: 0;
		background: transparent;
		color: inherit;
		text-align: left;
		padding: 12px 0;
		cursor: pointer;
		font: inherit;
		font-size: 14px;
	}
	.open:hover {
		text-decoration: underline;
		text-decoration-color: var(--line);
		text-underline-offset: 3px;
	}
	.bell {
		border: 0;
		background: transparent;
		color: var(--muted);
		width: 32px;
		height: 32px;
		border-radius: 10px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.bell:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.done .txt {
		color: var(--muted-2);
		text-decoration: line-through;
	}
	.due {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.due.late {
		color: var(--danger-ink);
		font-weight: 600;
	}
	.del {
		border: 0;
		background: transparent;
		color: var(--muted-2);
		width: 36px;
		height: 36px;
		border-radius: 10px;
		display: grid;
		place-items: center;
	}
	.del:hover {
		background: var(--chip);
		color: var(--danger);
	}
	.clear {
		font-size: 26px;
		color: var(--muted);
		border: 0 !important;
	}
	.more a {
		font-size: 13px;
	}
	.add {
		display: flex;
		align-items: center;
		gap: 10px;
		padding-top: 12px;
		color: var(--muted);
	}
	.add input {
		flex: 1;
		border: 0;
		outline: 0;
		background: transparent;
		font-size: 14px;
		min-width: 0;
		height: 36px;
	}
	.toggle-done {
		border: 0;
		background: transparent;
		color: var(--muted);
		font-size: 12px;
		white-space: nowrap;
	}
</style>
