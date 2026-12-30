<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import { invalidateAll } from '$app/navigation';
	import { tick } from 'svelte';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, localParts, longDate } from '#lib/time.ts';

	let dialog: HTMLDialogElement | undefined = $state();
	let textEl: HTMLInputElement | undefined = $state();
	let busy = $state(false);
	let confirmDelete = $state(false);

	let form = $state({ summary: '', list: '', date: '', time: '', description: '' });

	const st = $derived(ui.todoDialog);
	const editing = $derived(st?.mode === 'edit' ? st : null);
	const lists = $derived(st?.lists ?? []);

	$effect(() => {
		const d = ui.todoDialog;
		if (!dialog) return;
		if (d && !dialog.open) {
			confirmDelete = false;
			if (d.mode === 'edit') {
				const due = d.item.due;
				form = {
					summary: d.item.summary,
					list: d.list,
					date: due ? due.slice(0, 10) : '',
					time: due && due.length > 10 ? due.slice(11, 16) : '',
					description: d.item.description ?? ''
				};
			} else {
				const due = d.due ?? '';
				form = { summary: d.summary ?? '', list: d.list ?? d.lists[0]?.id ?? '', date: due.slice(0, 10), time: due.slice(11, 16), description: '' };
			}
			dialog.showModal();
			if (d.mode === 'new' && !form.summary) tick().then(() => textEl?.focus());
		} else if (!d && dialog.open) dialog.close();
	});

	const pad = (n: number) => String(n).padStart(2, '0');
	function preset(kind: 'none' | 'hour' | 'evening' | 'tomorrow' | 'weekend') {
		const now = localParts();
		if (kind === 'none') {
			form.date = '';
			form.time = '';
		} else if (kind === 'hour') {
			const p = localParts(new Date(Date.now() + 60 * 60_000));
			form.date = p.date;
			form.time = `${pad(p.hour)}:${pad(p.minute)}`;
		} else if (kind === 'evening') {
			form.date = now.date;
			form.time = '19:00';
		} else if (kind === 'tomorrow') {
			form.date = addDays(now.date, 1);
			form.time = '09:00';
		} else {
			const wd = (new Date(now.date + 'T12:00:00').getDay() + 6) % 7; // 0 = lunes
			form.date = addDays(now.date, wd >= 5 ? 7 - wd + 5 : 5 - wd);
			form.time = '10:00';
		}
	}

	const now = localParts();
	const eveningLeft = now.hour < 18;
	const due = $derived(form.date ? (form.time ? `${form.date}T${form.time}` : form.date) : null);
	const dueText = $derived.by(() => {
		if (!form.date) return 'Sin aviso';
		const day = form.date === now.date ? 'Hoy' : form.date === addDays(now.date, 1) ? 'Mañana' : longDate(form.date);
		return form.time ? `${day} a las ${form.time}` : `${day} · a tu hora por defecto`;
	});

	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			if (editing) {
				// Solo mandamos lo que ha cambiado
				const it = editing.item;
				const body: Record<string, unknown> = { list: editing.list, uid: it.uid };
				if (form.summary.trim() !== it.summary) body.summary = form.summary.trim();
				if (due !== it.due) body.due = due;
				if (form.description.trim() !== (it.description ?? '').trim()) body.description = form.description.trim();
				if (Object.keys(body).length === 2) {
					ui.todoDialog = null;
					return;
				}
				await api('/api/todos', { method: 'PATCH', body });
				ui.toast('Recordatorio guardado');
			} else {
				await api('/api/todos', {
					body: { summary: form.summary.trim(), list: form.list, due: due, description: form.description.trim() || undefined }
				});
				ui.toast(due ? `Te aviso: ${dueText.toLowerCase()}` : 'Apuntado en recordatorios');
			}
			ui.todoDialog = null;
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
			await api('/api/todos', { method: 'DELETE', body: { list: editing.list, uid: editing.item.uid } });
			ui.toast('Recordatorio eliminado');
			ui.todoDialog = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}
</script>

<dialog bind:this={dialog} onclose={() => (ui.todoDialog = null)} aria-labelledby="td-title">
	<form onsubmit={save}>
		<header>
			<h2 id="td-title" class="serif">{editing ? 'Recordatorio' : 'Nuevo recordatorio'}</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => (ui.todoDialog = null)} aria-label="Cerrar">
				<Icon name="close" size={16} />
			</button>
		</header>

		<div class="field">
			<label for="td-text">Qué</label>
			<input id="td-text" bind:this={textEl} class="input big" bind:value={form.summary} required maxlength="200" placeholder="Llamar al taller" />
		</div>

		{#if lists.length > 1}
			<div class="field">
				<label for="td-list">Lista</label>
				<select id="td-list" class="input" bind:value={form.list} disabled={!!editing}>
					{#each lists as l (l.id)}<option value={l.id} translate="no">{l.name}</option>{/each}
				</select>
			</div>
		{/if}

		<div class="field">
			<span class="label">Avisarme</span>
			<div class="when" class:set={!!form.date}>
				<Icon name="bell" size={16} />
				<span>{dueText}</span>
			</div>
			<div class="quick">
				<button type="button" class="pill" onclick={() => preset('hour')}>En 1 hora</button>
				{#if eveningLeft}<button type="button" class="pill" onclick={() => preset('evening')}>Esta tarde</button>{/if}
				<button type="button" class="pill" onclick={() => preset('tomorrow')}>Mañana 9:00</button>
				<button type="button" class="pill" onclick={() => preset('weekend')}>El sábado</button>
				{#if form.date}<button type="button" class="pill ghost" onclick={() => preset('none')}>Sin aviso</button>{/if}
			</div>
			<div class="dt">
				<DateField class="input mono" bind:value={form.date} aria-label="Día del aviso" />
				<TimeField class="input mono" bind:value={form.time} aria-label="Hora del aviso" disabled={!form.date} />
			</div>
		</div>

		<div class="field">
			<label for="td-notes">Notas</label>
			<textarea id="td-notes" class="input" bind:value={form.description} maxlength="1000" rows="2" placeholder="Opcional"></textarea>
		</div>

		<footer>
			{#if editing}
				<button type="button" class="btn" class:btn-danger={confirmDelete} onclick={remove} disabled={busy}>
					<Icon name="trash" size={16} />{confirmDelete ? '¿Seguro?' : 'Eliminar'}
				</button>
			{/if}
			<span class="spacer"></span>
			<button type="button" class="btn btn-ghost" onclick={() => (ui.todoDialog = null)}>Cancelar</button>
			<button class="btn btn-dark" disabled={busy || !form.summary.trim()}>{busy ? 'Guardando…' : 'Guardar'}</button>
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
		width: min(480px, calc(100vw - 24px));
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
	.when {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 46px;
		padding: 0 14px;
		border-radius: 14px;
		background: var(--chip);
		color: var(--muted);
		font-size: 14px;
		font-weight: 500;
	}
	.when.set {
		background: var(--pop-bg);
		color: var(--pop-text);
	}
	.when.set :global(svg) {
		color: var(--pop-ink);
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pill.ghost {
		background: transparent;
		color: var(--muted);
	}
	.dt {
		display: grid;
		grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
		gap: 8px;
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
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.98);
		}
	}
</style>
