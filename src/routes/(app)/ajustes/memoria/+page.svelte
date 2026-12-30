<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { localParts, shortDate } from '#lib/time.ts';
	import type { MemoryChange, Note } from '#lib/server/memory.ts';

	let { data } = $props();

	const label = $derived(Object.fromEntries(data.topics.map((t) => [t.id, t.label])) as Record<string, string>);
	const groups = $derived(
		data.topics
			.map((t) => ({ ...t, notes: data.notes.filter((n) => n.topic === t.id).sort((a, b) => (b.updated_at ?? b.created_at) - (a.updated_at ?? a.created_at)) }))
			.filter((g) => g.notes.length)
	);

	const SOURCE: Record<string, string> = { auto: 'lo apuntó solo', chat: 'se lo dijiste', manual: 'a mano' };
	const when = (ms: number) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
	const dayOf = (ms: number) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'Europe/Madrid' }).format(ms);

	let busy = $state(false);
	async function call(method: 'POST' | 'PUT' | 'DELETE', body: Record<string, unknown>, ok?: string) {
		busy = true;
		try {
			const r = await api<{ changed?: number }>('/api/memory', { method, body });
			if (ok) ui.toast(ok.replace('{n}', String(r.changed ?? '')));
			await invalidateAll();
			return true;
		} catch (e) {
			ui.error(e);
			return false;
		} finally {
			busy = false;
		}
	}

	// ---- Añadir ----
	let newText = $state('');
	let newTopic = $state('preferencias');
	async function add() {
		if (!newText.trim()) return;
		if (await call('POST', { text: newText, topic: newTopic }, 'Apuntado')) newText = '';
	}

	// ---- Editar ----
	let editing = $state<number | null>(null);
	let editText = $state('');
	let editTopic = $state('otros');
	function startEdit(n: Note) {
		editing = n.id;
		editText = n.text;
		editTopic = n.topic;
		asking = null;
	}
	async function save() {
		if (editing === null) return;
		if (await call('PUT', { id: editing, text: editText, topic: editTopic }, 'Guardado')) editing = null;
	}

	// ---- Borrar ----
	let asking = $state<number | null>(null);
	async function remove(id: number) {
		asking = null;
		await call('DELETE', { id }, 'Borrado (lo puedes deshacer abajo)');
	}

	// ---- Conversaciones, temas abiertos y lo apuntado en el cerebro ----
	let askTalk = $state<string | null>(null);
	let allTalks = $state(false);
	let allLearned = $state(false);
	const today = localParts().date;
	const talks = $derived(allTalks ? data.talks : data.talks.slice(0, 5));
	const learned = $derived(allLearned ? data.learned : data.learned.slice(0, 6));
	async function forget(body: Record<string, unknown>, msg: string) {
		askTalk = null;
		await call('DELETE', body, msg);
	}

	// ---- Cambios ----
	let allChanges = $state(false);
	const changes = $derived(allChanges ? data.changes : data.changes.slice(0, 8));
	const OP: Record<MemoryChange['op'], { t: string; icon: string }> = {
		add: { t: 'Apuntó', icon: 'plus' },
		update: { t: 'Corrigió', icon: 'edit' },
		delete: { t: 'Quitó', icon: 'trash' }
	};
	const CH_SOURCE: Record<string, string> = { auto: 'Al repasar una conversación', chat: 'En la conversación', manual: 'Tú' };
</script>

<svelte:head><title>Memoria · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Memoria</h1>
		<p>
			Lo que el asistente sabe de ti. Lo lee en cada conversación (web, Telegram, apps y llamadas), así que tus preferencias se aplican siempre. Aquí puedes
			corregirlo, borrarlo o añadir lo que quieras.
		</p>
	</div>
</div>

{#if data.cerebro}
	<section class="card cerebro-note">
		<h2 class="card-title">Ahora la memoria es tu cerebro</h2>
		<p class="small muted lead">
			Lo que el asistente aprende va al inbox de tu vault (raw/inbox/) y el bibliotecario lo ordena en el wiki cada noche. Esta memoria antigua queda
			<strong>de solo lectura</strong> hasta que confirmes que la migración está bien.
			{#if data.exported}Se exportó entera a <span class="mono" translate="no">raw/import/memoria-dashboard-{data.exported.split(':')[0]}.md</span> ({data.exported.split(':')[1]} notas).{:else}No se llegó a exportar.{/if}
		</p>
	</section>
{/if}

<section class="card">
	<div class="row-between">
		<div>
			<h2 class="card-title">Aprender solo</h2>
			<p class="small muted lead">
				Cuando una conversación lleva unos minutos parada (y al colgar cada llamada), Claude Haiku la repasa y apunta lo que merezca la pena: datos tuyos, cómo
				quieres que te hable o haga las cosas, y las correcciones que le hagas. Si algo cambia, corrige la nota en vez de añadir otra. Lo pasajero no lo guarda.
				Cuesta una consulta corta por conversación (lo ves en Consumo › Memoria).
			</p>
		</div>
		<label class="switch">
			<input type="checkbox" checked={data.auto} disabled={!data.claude || busy} onchange={(e) => call('POST', { auto: e.currentTarget.checked }, e.currentTarget.checked ? 'Aprenderá solo' : 'Solo apuntará lo que le pidas')} />
			<span></span><span class="sr-only">Aprender solo</span>
		</label>
	</div>
	{#if data.notes.length > 1 && !data.cerebro}
		<div class="tidy">
			<button class="btn btn-soft btn-sm" disabled={busy || !data.claude} onclick={() => call('POST', { reorganize: true }, 'Ordenada: {n} cambios')}>
				<Icon name="sparkle" size={14} />{busy ? 'Un momento…' : 'Ordenar con Claude'}
			</button>
			<span class="tiny muted">Pone cada nota en su tema, junta las repetidas y arregla las que se contradicen.</span>
		</div>
	{/if}
</section>

{#snippet bin(key: string, body: Record<string, unknown>, msg: string)}
	<div class="n-acts">
		{#if askTalk === key}
			<button class="btn btn-sm btn-danger" disabled={busy} onclick={() => forget(body, msg)}>Borrar</button>
			<button class="btn btn-sm btn-ghost" onclick={() => (askTalk = null)}>No</button>
		{:else}
			<button class="ic" onclick={() => (askTalk = key)} aria-label="Borrar"><Icon name="trash" size={15} /></button>
		{/if}
	</div>
{/snippet}

<section class="card">
	<div>
		<h2 class="card-title">Temas abiertos</h2>
		<p class="small muted lead">Cosas que le has contado y por las que te preguntará. Lo delicado no lo saca él. Cuándo pregunta se cambia en <a href="/ajustes/tars">Ajustes › TARS</a>.</p>
	</div>
	{#if !data.threads.length}
		<p class="small muted">Ahora mismo, ninguno.</p>
	{:else}
		<ul class="notes">
			{#each data.threads as t (t.id)}
				<li>
					<div class="n-main">
						<span class="n-t" translate="no">{t.topic}</span>
						<span class="small muted" translate="no">{t.question}</span>
						<span class="tiny muted">{t.asked ? 'Te lo ha preguntado' : t.private ? 'Delicado: no te preguntará' : t.from > today ? `Desde el ${shortDate(t.from)}` : 'Cuando toque'}</span>
					</div>
					{@render bin(`h${t.id}`, { thread: t.id }, 'Olvidado')}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="card">
	<div>
		<h2 class="card-title">De qué habéis hablado</h2>
		<p class="small muted lead">Un resumen de cada conversación, para seguirla otro día desde cualquier sitio. Se olvidan a los tres meses.</p>
	</div>
	{#if !data.talks.length}
		<p class="small muted">Todavía nada. Aparecerán unos minutos después de hablar con él.</p>
	{:else}
		<ul class="notes">
			{#each talks as t (t.id)}
				<li>
					<div class="n-main">
						<span class="n-t" translate="no">{t.summary}</span>
						<span class="tiny muted">{when(t.at)} · {t.via}{t.private ? ' · delicado' : ''}</span>
					</div>
					{@render bin(`t${t.id}`, { talk: t.id }, 'Olvidada')}
				</li>
			{/each}
		</ul>
		{#if data.talks.length > 5}<button class="more" onclick={() => (allTalks = !allTalks)}>{allTalks ? 'Ver menos' : `Ver las ${data.talks.length}`}</button>{/if}
	{/if}
</section>

{#if data.learned.length}
	<section class="card">
		<div>
			<h2 class="card-title">Lo que ha apuntado este mes</h2>
			<p class="small muted lead">Está en tu cerebro, donde no se borra nada desde aquí. Con «Ya no vale» se apunta la corrección y el bibliotecario lo arregla esta noche. Para borrarlo del todo, hazlo en Obsidian.</p>
		</div>
		<ul class="notes">
			{#each learned as l (l.when + l.agent + l.text)}
				<li>
					<div class="n-main">
						<span class="n-t" translate="no">{l.text}</span>
						<span class="tiny muted mono" translate="no">{l.when} · {l.agent}</span>
					</div>
					{#if !l.text.startsWith('Corrige')}<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => call('POST', { wrong: l.text }, 'Apuntado: ya no vale')}>Ya no vale</button>{/if}
				</li>
			{/each}
		</ul>
		{#if data.learned.length > 6}<button class="more" onclick={() => (allLearned = !allLearned)}>{allLearned ? 'Ver menos' : `Ver las ${data.learned.length}`}</button>{/if}
	</section>
{/if}

<div class="legacy" inert={data.cerebro} class:old-ro={data.cerebro}>
<section class="card">
	<h2 class="card-title">Lo que sabe de ti <span class="count muted">{data.notes.length}</span></h2>

	<div class="add">
		<textarea class="input" rows="2" maxlength="1000" placeholder="Algo que quieras que sepa: «Prefiero respuestas cortas», «Mi hermana se llama Sofía»…" bind:value={newText}
		></textarea>
		<div class="add-row">
			<select class="input" bind:value={newTopic} aria-label="Tema">
				{#each data.topics as t}<option value={t.id}>{t.label}</option>{/each}
			</select>
			<button class="btn btn-dark" disabled={!newText.trim() || busy} onclick={add}><Icon name="plus" size={16} />Apuntar</button>
		</div>
	</div>

	{#if !groups.length}
		<p class="small muted">Aún no sabe nada de ti. Irá apuntando lo que le cuentes, o escríbelo aquí.</p>
	{/if}
	{#each groups as g (g.id)}
		<div class="group">
			<h3 class="g-t">{g.label}</h3>
			<ul class="notes">
				{#each g.notes as n (n.id)}
					<li class:editing={editing === n.id}>
						{#if editing === n.id}
							<textarea class="input" rows="2" maxlength="1000" bind:value={editText}></textarea>
							<div class="add-row">
								<select class="input" bind:value={editTopic} aria-label="Tema">
									{#each data.topics as t}<option value={t.id}>{t.label}</option>{/each}
								</select>
								<button class="btn btn-ghost btn-sm" onclick={() => (editing = null)}>Cancelar</button>
								<button class="btn btn-dark btn-sm" disabled={!editText.trim() || busy} onclick={save}>Guardar</button>
							</div>
						{:else}
							<div class="n-main">
								<span class="n-t" translate="no">{n.text}</span>
								<span class="tiny muted">{SOURCE[n.source] ?? n.source} · {dayOf(n.updated_at ?? n.created_at)}{n.updated_at ? ' (corregida)' : ''}</span>
							</div>
							<div class="n-acts">
								{#if asking === n.id}
									<button class="btn btn-sm btn-danger" onclick={() => remove(n.id)}>Borrar</button>
									<button class="btn btn-sm btn-ghost" onclick={() => (asking = null)}>No</button>
								{:else}
									<button class="ic" onclick={() => startEdit(n)} aria-label="Corregir"><Icon name="edit" size={15} /></button>
									<button class="ic" onclick={() => (asking = n.id)} aria-label="Borrar"><Icon name="trash" size={15} /></button>
								{/if}
							</div>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</section>

<section class="card">
	<h2 class="card-title">Últimos cambios</h2>
	{#if !data.changes.length}
		<p class="small muted">Todavía nada.</p>
	{:else}
		<ul class="changes">
			{#each changes as c (c.id)}
				{@const n = c.after ?? c.before}
				<li class:undone={c.undone}>
					<span class="c-ic"><Icon name={OP[c.op].icon} size={14} /></span>
					<div class="c-main">
						<span class="small"><b>{OP[c.op].t}</b>{n ? ` · ${label[n.topic] ?? n.topic}` : ''}</span>
						{#if c.op === 'update' && c.before && c.after && c.before.text !== c.after.text}
							<span class="small old" translate="no">{c.before.text}</span>
							<span class="small" translate="no">{c.after.text}</span>
						{:else if n}
							<span class="small" class:old={c.op === 'delete'} translate="no">{n.text}</span>
						{/if}
						<span class="tiny muted">{CH_SOURCE[c.source] ?? c.source} · {when(c.at)}{c.why ? ` · ${c.why}` : ''}</span>
					</div>
					{#if c.undone}
						<span class="tiny muted">deshecho</span>
					{:else}
						<button class="btn btn-sm btn-ghost" disabled={busy} onclick={() => call('POST', { undo: c.id }, 'Deshecho')}>Deshacer</button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if data.changes.length > 8}
			<button class="more" onclick={() => (allChanges = !allChanges)}>{allChanges ? 'Ver menos' : `Ver los ${data.changes.length}`}</button>
		{/if}
	{/if}
</section>
</div>

<style>
	/* Las mismas separaciones que las demás tarjetas de la página */
	.legacy {
		display: contents;
	}
	.old-ro > section {
		opacity: 0.7;
	}
	.cerebro-note {
		border-color: var(--link);
	}
	section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title {
		margin: 0;
		display: flex;
		align-items: baseline;
		gap: 8px;
	}
	.count {
		font-size: 14px;
		font-weight: 500;
	}
	.lead {
		margin: 6px 0 0;
		line-height: 1.5;
		max-width: 720px;
	}
	.row-between {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
	}
	.tidy {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.add {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.add-row {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.add-row select {
		width: auto;
		min-width: 0;
		flex: 0 1 auto;
		margin-right: auto;
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.g-t {
		margin: 6px 0 0;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
	}
	.notes,
	.changes {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.notes li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.notes li.editing {
		flex-direction: column;
		align-items: stretch;
	}
	.n-main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}
	.n-t {
		font-size: 14px;
		line-height: 1.45;
	}
	.n-acts {
		display: flex;
		gap: 4px;
		flex: none;
	}
	.ic {
		border: 0;
		background: none;
		color: var(--muted);
		padding: 6px;
		border-radius: 8px;
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.ic:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.changes li {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.changes li.undone {
		opacity: 0.55;
	}
	.c-ic {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		border-radius: 8px;
		background: var(--chip);
		flex: none;
		margin-top: 1px;
	}
	.c-main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}
	.old {
		color: var(--muted);
		text-decoration: line-through;
	}
	.more {
		align-self: flex-start;
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}
	.switch {
		position: relative;
		width: 44px;
		height: 26px;
		flex-shrink: 0;
		cursor: pointer;
	}
	.switch input {
		position: absolute;
		opacity: 0;
		inset: 0;
		margin: 0;
		cursor: pointer;
	}
	.switch span:not(.sr-only) {
		position: absolute;
		inset: 0;
		border-radius: 99px;
		background: var(--line);
		transition: background 0.15s;
		pointer-events: none;
	}
	.switch span:not(.sr-only)::after {
		content: '';
		position: absolute;
		top: 3px;
		left: 3px;
		width: 20px;
		height: 20px;
		border-radius: 99px;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.2);
		transition: transform 0.15s;
	}
	.switch input:checked + span {
		background: var(--ink);
	}
	.switch input:checked + span::after {
		transform: translateX(18px);
	}
	.switch input:focus-visible + span {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
</style>
