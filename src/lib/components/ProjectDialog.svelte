<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import DateField from '#lib/components/DateField.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { AREA_LABEL, areasFor, SIZE_LABEL, SIZES, STATUS_LABEL, STATUSES, type ProjectArea, type ProjectSize, type ProjectStatus } from '#lib/projects.ts';

	let dialog: HTMLDialogElement | undefined = $state();
	let titleEl: HTMLInputElement | undefined = $state();
	let busy = $state(false);
	let confirmDelete = $state(false);

	let form = $state({
		title: '',
		status: 'idea' as ProjectStatus,
		next_step: '',
		notes: '',
		size: null as ProjectSize | null,
		tags: '',
		link: '',
		area: 'personal' as ProjectArea,
		due_date: ''
	});

	const editing = $derived(ui.projectDialog?.mode === 'edit' ? ui.projectDialog.project : null);

	$effect(() => {
		const d = ui.projectDialog;
		if (!dialog) return;
		if (d && !dialog.open) {
			confirmDelete = false;
			if (d.mode === 'edit') {
				const p = d.project;
				form = {
					title: p.title,
					status: p.status,
					next_step: p.next_step ?? '',
					notes: p.notes ?? '',
					size: p.size,
					tags: p.tags.join(', '),
					link: p.link ?? '',
					area: p.area,
					due_date: p.due_date ?? ''
				};
			} else {
				form = { title: d.title ?? '', status: d.status ?? 'idea', next_step: '', notes: '', size: null, tags: '', link: '', area: d.area ?? 'personal', due_date: '' };
			}
			dialog.showModal();
			if (d.mode === 'new') tick().then(() => titleEl?.focus());
		} else if (!d && dialog.open) {
			dialog.close();
		}
	});

	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		// La idea se edita en la página del proyecto (puede ser larga): aquí solo al crearlo
		const { notes, due_date, ...rest } = form;
		const base = { ...rest, due_date: due_date || null };
		const payload = editing ? base : { ...base, notes };
		try {
			if (editing) {
				await api('/api/projects', { method: 'PATCH', body: { ...payload, id: editing.id } });
				ui.toast('Proyecto guardado');
			} else {
				await api('/api/projects', { body: payload });
				ui.toast('Proyecto apuntado');
			}
			ui.projectDialog = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}

	async function remove() {
		if (!editing) return;
		if (!confirmDelete) {
			confirmDelete = true;
			return;
		}
		busy = true;
		try {
			const id = editing.id;
			await api('/api/projects', { method: 'DELETE', body: { id } });
			ui.toast('Proyecto borrado');
			ui.projectDialog = null;
			if (page.url.pathname === `/proyectos/${id}`) await goto('/proyectos');
			else await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}
</script>

<dialog bind:this={dialog} onclose={() => (ui.projectDialog = null)} aria-labelledby="pj-title">
	<form onsubmit={save}>
		<header>
			<h2 id="pj-title" class="serif">{editing ? 'Proyecto' : 'Nuevo proyecto'}</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => (ui.projectDialog = null)} aria-label="Cerrar">
				<Icon name="close" size={16} />
			</button>
		</header>

		<div class="field">
			<label for="pj-name">Nombre</label>
			<input
				id="pj-name"
				bind:this={titleEl}
				class="input big"
				bind:value={form.title}
				required
				maxlength="120"
				placeholder={form.area === 'uni' ? 'Trabajo de Ecología, prácticas…' : form.area === 'trabajo' ? 'Preparar el informe, el inventario…' : 'Restaurar una bici antigua'}
			/>
		</div>

		<div class="grid2">
			<div class="field">
				<span class="label">De</span>
				<div class="areas" role="group" aria-label="Personal, de la uni o del trabajo">
					{#each areasFor(page.data.features) as a}
						<button type="button" class="pill" aria-pressed={form.area === a} onclick={() => (form.area = a)}>{AREA_LABEL[a]}</button>
					{/each}
				</div>
			</div>
			<div class="field">
				<label for="pj-due">Fecha de entrega</label>
				<DateField id="pj-due" class="input mono" bind:value={form.due_date} />
			</div>
		</div>

		<div class="field">
			<span class="label">Estado</span>
			<div class="states" role="group" aria-label="Estado">
				{#each STATUSES as s}
					<button type="button" class="st st-{s}" aria-pressed={form.status === s} onclick={() => (form.status = s)}>
						<i></i>{STATUS_LABEL[s]}
					</button>
				{/each}
			</div>
		</div>

		<div class="field">
			<label for="pj-next">{form.status === 'waiting' ? 'Qué estás esperando' : 'Siguiente paso'}</label>
			<input
				id="pj-next"
				class="input"
				bind:value={form.next_step}
				maxlength="200"
				placeholder={form.status === 'waiting' ? 'Que lleguen las piezas' : 'Lo primero que harías al sentarte'}
			/>
		</div>

		{#if !editing}
		<div class="field">
			<label for="pj-notes">La idea</label>
			<textarea id="pj-notes" class="input" bind:value={form.notes} maxlength="20000" placeholder="Ideas, materiales, enlaces, lo que se te ocurra"></textarea>
		</div>
		{/if}

		<div class="grid2">
			{#if form.area === 'personal'}
			<div class="field">
				<span class="label">Cuánto da de sí</span>
				<div class="quick">
					{#each SIZES as s}
						<button type="button" class="pill" aria-pressed={form.size === s} onclick={() => (form.size = form.size === s ? null : s)}>{SIZE_LABEL[s]}</button>
					{/each}
				</div>
			</div>
			{/if}
			<div class="field">
				<label for="pj-tags">{form.area === 'uni' ? 'Asignatura / etiquetas' : 'Etiquetas'}</label>
				<input id="pj-tags" class="input" bind:value={form.tags} maxlength="160" placeholder={form.area === 'uni' ? 'ecología, prácticas' : form.area === 'trabajo' ? 'cliente, informe' : 'casa, manualidades'} />
			</div>
		</div>

		<div class="field">
			<label for="pj-link">Enlace</label>
			<input id="pj-link" class="input" bind:value={form.link} maxlength="500" inputmode="url" placeholder="github.com/tu-usuario/…" />
		</div>

		<footer>
			{#if editing}
				<button type="button" class="btn" class:btn-danger={confirmDelete} onclick={remove} disabled={busy}>
					<Icon name="trash" size={16} />{confirmDelete ? '¿Seguro?' : 'Borrar'}
				</button>
			{/if}
			<span class="spacer"></span>
			<button type="button" class="btn btn-ghost" onclick={() => (ui.projectDialog = null)}>Cancelar</button>
			<button class="btn btn-dark" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
		</footer>
	</form>
</dialog>

<style>
	dialog {
		border: 0;
		padding: 0;
		border-radius: var(--radius-xl);
		background: var(--card);
		color: var(--ink);
		width: min(560px, calc(100vw - 24px));
		max-height: calc(100dvh - 24px);
		box-shadow: var(--shadow-pop);
	}
	dialog::backdrop {
		background: rgb(14 15 18 / 0.35);
		backdrop-filter: blur(3px);
	}
	dialog[open] {
		animation: pop 0.22s cubic-bezier(0.2, 0.9, 0.3, 1.1);
	}
	form {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		margin: 0;
		font-size: 34px;
		line-height: 1;
	}
	.big {
		height: 50px;
		font-size: 16px;
	}
	.states {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 6px;
	}
	.st {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 42px;
		border: 0;
		border-radius: 12px;
		background: var(--chip);
		color: var(--ink);
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
	}
	.st i {
		width: 8px;
		height: 8px;
		border-radius: 9px;
		background: var(--st);
		flex-shrink: 0;
	}
	.st[aria-pressed='true'] {
		background: var(--ink);
		color: var(--bg);
	}
	.st-idea {
		--st: var(--muted-2);
	}
	.st-progress {
		--st: var(--accent);
	}
	.st-waiting {
		--st: #f2a33c;
	}
	.st-done {
		--st: var(--ok);
	}
	.areas {
		display: flex;
		gap: 6px;
	}
	.areas .pill {
		flex: 1;
		justify-content: center;
		height: 42px;
		border-radius: 12px;
	}
	.areas .pill[aria-pressed='true'] {
		background: var(--ink);
		color: var(--bg);
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.quick {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		align-items: center;
		min-height: 44px;
	}
	footer {
		display: flex;
		gap: 8px;
		align-items: center;
		padding-top: 4px;
	}
	.spacer {
		flex: 1;
	}
	@media (max-width: 560px) {
		dialog {
			margin: auto auto 0;
			width: 100%;
			max-width: 100%;
			border-radius: var(--radius-xl) var(--radius-xl) 0 0;
			padding-bottom: env(safe-area-inset-bottom);
		}
		form {
			padding: 20px;
		}
		.states {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.grid2 {
			grid-template-columns: 1fr;
		}
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.98);
		}
	}
</style>
