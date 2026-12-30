<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, todayISO } from '#lib/time.ts';

	let dialog: HTMLDialogElement | undefined = $state();
	let busy = $state(false);
	let confirmDelete = $state(false);

	let form = $state({
		title: '',
		date: '',
		allDay: false,
		start: '09:00',
		end: '10:00',
		location: '',
		description: ''
	});

	const editing = $derived(ui.eventDialog?.mode === 'edit' ? ui.eventDialog.event : null);

	// Calendario: el predeterminado si no eliges otro (se cargan al abrir, una vez)
	type Cal = { id: string; name: string; color: string | null; primary: boolean };
	let cals = $state<Cal[]>([]);
	let defaultCal = $state('');
	let calendarId = $state('');
	const realId = (id: string) => (id === 'primary' ? (cals.find((c) => c.primary)?.id ?? id) : id);
	// Al editar uno de un calendario de solo lectura (p. ej. el de la uni) no se puede cambiar
	const canPick = $derived(cals.length > 1 && (!editing || cals.some((c) => c.id === realId(editing.calendarId))));
	const calColor = $derived(cals.find((c) => c.id === calendarId)?.color ?? null);
	async function loadCals() {
		if (cals.length) return;
		try {
			const r = await api<{ calendars: Cal[]; defaultId: string }>('/api/events');
			cals = r.calendars;
			defaultCal = r.defaultId;
		} catch {
			/* sin la lista, va al predeterminado */
		}
	}

	$effect(() => {
		const d = ui.eventDialog;
		if (!dialog) return;
		if (d && !dialog.open) {
			confirmDelete = false;
			if (d.mode === 'edit') {
				const e = d.event;
				form = {
					title: e.title,
					date: e.start.slice(0, 10),
					allDay: e.allDay,
					start: e.allDay ? '09:00' : e.start.slice(11, 16),
					end: e.allDay ? '10:00' : e.end.slice(11, 16),
					location: e.location ?? '',
					description: e.description ?? ''
				};
			} else {
				const now = new Date();
				// Desde la vista por horas llega la hora en la que has tocado
				const [th, tm] = (d.time ?? '').split(':').map(Number);
				const h = d.time ? Math.min(22, th) : Math.min(22, now.getHours() + 1);
				const m = d.time ? (tm >= 30 ? '30' : '00') : '00';
				form = {
					title: d.title ?? '',
					date: d.date ?? todayISO(),
					allDay: false,
					start: `${String(h).padStart(2, '0')}:${m}`,
					end: `${String(h + 1).padStart(2, '0')}:${m}`,
					location: '',
					description: ''
				};
			}
			const fromEvent = d.mode === 'edit' ? d.event.calendarId : null;
			calendarId = fromEvent ? realId(fromEvent) : defaultCal;
			loadCals().then(() => {
				calendarId = fromEvent ? realId(fromEvent) : calendarId || defaultCal;
			});
			dialog.showModal();
		} else if (!d && dialog.open) {
			dialog.close();
		}
	});

	function onStartChange() {
		// Mantener la duración de 1 h si el fin queda antes del inicio
		if (form.end <= form.start) {
			const [h, m] = form.start.split(':').map(Number);
			const t = Math.min(23 * 60 + 59, h * 60 + m + 60);
			form.end = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
		}
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		const payload = {
			title: form.title,
			date: form.date,
			start: form.allDay ? undefined : form.start,
			end: form.allDay ? undefined : form.end,
			location: form.location,
			description: form.description
		};
		try {
			if (editing) {
				const moved = canPick && calendarId && calendarId !== realId(editing.calendarId);
				await api('/api/events', {
					method: 'PATCH',
					body: { ...payload, id: editing.id, calendarId: editing.calendarId, toCalendarId: moved ? calendarId : undefined }
				});
				ui.toast(moved ? `Evento movido a ${cals.find((c) => c.id === calendarId)?.name ?? 'otro calendario'}` : 'Evento actualizado');
			} else {
				await api('/api/events', { body: { ...payload, calendarId: calendarId || undefined } });
				const other = calendarId && calendarId !== defaultCal ? cals.find((c) => c.id === calendarId)?.name : null;
				ui.toast(other ? `Evento creado en ${other}` : 'Evento creado');
			}
			ui.eventDialog = null;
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
			await api('/api/events', { method: 'DELETE', body: { id: editing.id, calendarId: editing.calendarId } });
			ui.toast('Evento borrado');
			ui.eventDialog = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}

	const quickDates = $derived([
		{ label: 'Hoy', date: todayISO() },
		{ label: 'Mañana', date: addDays(todayISO(), 1) }
	]);
</script>

<dialog bind:this={dialog} onclose={() => (ui.eventDialog = null)} aria-labelledby="ev-title">
	<form onsubmit={save}>
		<header>
			<h2 id="ev-title" class="serif">{editing ? 'Editar evento' : 'Nuevo evento'}</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => (ui.eventDialog = null)} aria-label="Cerrar">
				<Icon name="close" size={16} />
			</button>
		</header>

		<div class="field">
			<label for="ev-name">Título</label>
			<input id="ev-name" class="input big" bind:value={form.title} required maxlength="200" placeholder="Gym · tren superior" />
		</div>

		{#if canPick}
			<div class="field">
				<label for="ev-cal">Calendario</label>
				<div class="cal-pick">
					<i class="cal-dot" style="background: {calColor ?? 'var(--dash)'}"></i>
					<select id="ev-cal" class="input" bind:value={calendarId}>
						{#each cals as c (c.id)}
							<option value={c.id}>{c.name}{c.id === defaultCal ? ' (predeterminado)' : ''}</option>
						{/each}
					</select>
				</div>
			</div>
		{/if}

		<div class="grid2">
			<div class="field">
				<label for="ev-date">Fecha</label>
				<DateField id="ev-date" class="input" bind:value={form.date} required />
			</div>
			<div class="field">
				<span class="label">Atajos</span>
				<div class="quick">
					{#each quickDates as q}
						<button type="button" class="pill" aria-pressed={form.date === q.date} onclick={() => (form.date = q.date)}>{q.label}</button>
					{/each}
					<label class="pill allday">
						<input type="checkbox" class="check" bind:checked={form.allDay} /> Todo el día
					</label>
				</div>
			</div>
		</div>

		{#if !form.allDay}
			<div class="grid2">
				<div class="field">
					<label for="ev-start">Empieza</label>
					<TimeField id="ev-start" class="input mono" bind:value={form.start} onchange={onStartChange} required />
				</div>
				<div class="field">
					<label for="ev-end">Termina</label>
					<TimeField id="ev-end" class="input mono" bind:value={form.end} required />
				</div>
			</div>
		{/if}

		<div class="field">
			<label for="ev-loc">Lugar</label>
			<input id="ev-loc" class="input" bind:value={form.location} maxlength="200" placeholder="Opcional" />
		</div>
		<div class="field">
			<label for="ev-desc">Notas</label>
			<textarea id="ev-desc" class="input" bind:value={form.description} maxlength="2000" placeholder="Opcional"></textarea>
		</div>

		<footer>
			{#if editing}
				<button type="button" class="btn" class:btn-danger={confirmDelete} onclick={remove} disabled={busy}>
					<Icon name="trash" size={16} />{confirmDelete ? '¿Seguro?' : 'Borrar'}
				</button>
			{/if}
			<span class="spacer"></span>
			<button type="button" class="btn btn-ghost" onclick={() => (ui.eventDialog = null)}>Cancelar</button>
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
		width: min(520px, calc(100vw - 24px));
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
	.allday {
		cursor: pointer;
	}
	.cal-pick {
		position: relative;
	}
	.cal-pick select {
		padding-left: 34px;
	}
	.cal-dot {
		position: absolute;
		left: 14px;
		top: 50%;
		width: 10px;
		height: 10px;
		margin-top: -5px;
		border-radius: 50%;
		pointer-events: none;
	}
	.allday .check {
		width: 16px;
		height: 16px;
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
	@media (max-width: 520px) {
		dialog {
			margin: auto auto 0;
			width: 100%;
			max-width: 100%;
			border-radius: var(--radius-xl) var(--radius-xl) 0 0;
			padding-bottom: env(safe-area-inset-bottom);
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
