<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { daysUntil, dueLabel } from '#lib/projects.ts';

	let { data } = $props();

	const KIND: Record<string, string> = { exam: 'Examen', entrega: 'Entrega', event: 'Otro' };

	let calendarId = $state('');
	let beforeOn = $state(true);
	let before = $state('20:00');
	let dayOn = $state(true);
	let day = $state('09:00');
	let dirty = $state(false);

	$effect(() => {
		calendarId = data.settings.calendarId;
		beforeOn = !!data.settings.dayBefore;
		before = data.settings.dayBefore || '20:00';
		dayOn = !!data.settings.sameDay;
		day = data.settings.sameDay || '09:00';
		dirty = false;
	});

	async function chooseCalendar(id: string) {
		calendarId = id;
		try {
			await api('/api/uni', { method: 'PUT', body: { calendarId: id } });
			ui.toast(id ? 'Calendario de la uni guardado' : 'Sin calendario de la uni');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// Fechas de los proyectos en Google Calendar
	let pcal = $state('');
	let pcalBusy = $state(false);
	$effect(() => {
		pcal = data.projectCal.calendarId;
	});
	const writable = $derived(data.calendars.filter((c) => c.writable));
	async function chooseProjectCal(id: string) {
		pcal = id;
		pcalBusy = true;
		try {
			const r = await api<{ events: number }>('/api/projects/calendar', { method: 'PUT', body: { calendarId: id } });
			ui.toast(id ? `Fechas en el calendario: ${r.events}` : 'Fechas quitadas del calendario');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			await invalidateAll();
		} finally {
			pcalBusy = false;
		}
	}

	// Los proyectos de la uni, al calendario de la uni
	const uniCal = $derived(data.calendars.find((c) => c.id === calendarId));
	async function setUniToUni(on: boolean) {
		pcalBusy = true;
		try {
			await api('/api/projects/calendar', { method: 'PUT', body: { uniToUni: on } });
			ui.toast(on ? 'Los proyectos de la uni van a su calendario' : 'Todos los proyectos van al calendario de proyectos');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			pcalBusy = false;
		}
	}

	async function save() {
		try {
			await api('/api/uni', { method: 'PUT', body: { dayBefore: beforeOn ? before : '', sameDay: dayOn ? day : '' } });
			ui.toast('Avisos de entregas guardados');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const fmtDate = (iso: string) => {
		const [y, m, d] = iso.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
	};
</script>

<svelte:head><title>Universidad · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Universidad</h1>
		<p>El calendario donde la uni pone las entregas y los exámenes. Salen en Proyectos › Uni y te avisa de ellos, igual que de las fechas que pongas en tus proyectos.</p>
	</div>
</div>

<section class="card">
	<h2 class="card-title">Calendario de la uni</h2>
	{#if !data.google}
		<p class="small muted lead">Conecta Google Calendar en <a href="/ajustes/integraciones">Integraciones</a> para poder elegirlo.</p>
	{:else}
		<div class="field">
			<label for="ucal">Calendario</label>
			<select id="ucal" class="input" value={calendarId} onchange={(e) => chooseCalendar(e.currentTarget.value)}>
				<option value="">Ninguno</option>
				{#each data.calendars as c (c.id)}
					<option value={c.id}>{c.name}{c.writable ? '' : ' (solo lectura)'}</option>
				{/each}
			</select>
		</div>
		{#if data.problem}
			<p class="small err">{data.problem}</p>
		{:else if calendarId}
			{#if data.preview.length}
				<div class="preview">
					<span class="label">Lo próximo que hay</span>
					<ul>
						{#each data.preview as d (d.key)}
							<li>
								<span class="kind {d.kind}">{KIND[d.kind]}</span>
								<span class="t" translate="no">{d.title}</span>
								<span class="when small muted mono">{fmtDate(d.date)}{d.time ? ` · ${d.time}` : ''}{daysUntil(d.date) < 7 ? ` · ${dueLabel(d.date)}` : ''}</span>
							</li>
						{/each}
					</ul>
					<p class="small muted">Lo que lleva «examen», «parcial», «final»… en el título cuenta como examen; «entrega», «práctica», «trabajo»… como entrega.</p>
				</div>
			{:else}
				<p class="small muted lead">No hay nada en los próximos 60 días.</p>
			{/if}
		{/if}
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Fechas de los proyectos en Google Calendar</h2>
	<p class="small muted lead">
		La entrega de cada proyecto y la fecha de cada paso pendiente, como eventos de día completo. Se mantienen solos: si
		cambias una fecha, marcas un paso o terminas un proyecto, el evento cambia o desaparece en menos de un minuto.
	</p>
	{#if !data.google}
		<p class="small muted lead">Conecta Google Calendar en <a href="/ajustes/integraciones">Integraciones</a> para poder elegirlo.</p>
	{:else}
		<div class="field">
			<label for="pcal">Calendario</label>
			<select id="pcal" class="input" value={pcal} disabled={pcalBusy} onchange={(e) => chooseProjectCal(e.currentTarget.value)}>
				<option value="">No ponerlas</option>
				{#each writable as c (c.id)}
					<option value={c.id}>{c.name}{c.primary ? ' (principal)' : ''}</option>
				{/each}
			</select>
		</div>
		<p class="small muted lead">
			Mejor uno solo para esto: en Google Calendar, <i>Otros calendarios › + › Crear calendario</i>, llámalo «Proyectos» y elígelo aquí (puede tardar un
			minuto en aparecer). Así puedes ocultarlo o darle su color.
		</p>
		<label class="uni-opt">
			<input type="checkbox" class="check" checked={data.projectCal.uniToUni} disabled={pcalBusy} onchange={(e) => setUniToUni(e.currentTarget.checked)} />
			<span>
				Los proyectos del área <b>Uni</b> (y sus pasos), al calendario de la uni{uniCal ? ` («${uniCal.name}»)` : ''}
				<span class="small muted">
					{#if !calendarId}
						· Elige arriba el calendario de la uni.
					{:else if uniCal && !uniCal.writable}
						· Ese calendario es de solo lectura: siguen yendo al de proyectos.
					{:else if data.projectCal.uniToUni && data.projectCal.inUni}
						· {data.projectCal.inUni} {data.projectCal.inUni === 1 ? 'fecha' : 'fechas'} ahí.
					{/if}
				</span>
			</span>
		</label>
		{#if data.projectCal.error && pcal}
			<p class="small err">Google ha dado un error: {data.projectCal.error}. Se reintenta solo cada 5 minutos.</p>
		{:else if pcal}
			<p class="small muted lead">{pcalBusy ? 'Poniéndolas…' : `${data.projectCal.events - data.projectCal.inUni} ${data.projectCal.events - data.projectCal.inUni === 1 ? 'fecha' : 'fechas'} en este calendario.`}</p>
		{/if}
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Avisos de entregas y exámenes</h2>
	<p class="small muted lead">
		Para lo del calendario de la uni, la fecha de entrega de cada proyecto y las fechas de sus pasos.
		{#if !data.canNotify}<br /><b>Ahora mismo no te llegaría nada:</b> activa un canal en <a href="/ajustes/avisos">Avisos</a>.{/if}
	</p>
	<div class="rows">
		<label class="inline"><input type="checkbox" class="check" bind:checked={beforeOn} onchange={() => (dirty = true)} /> El día antes a las</label>
		<TimeField class="input mono time" bind:value={before} oninput={() => (dirty = true)} disabled={!beforeOn} aria-label="Hora del aviso del día antes" />
		<label class="inline"><input type="checkbox" class="check" bind:checked={dayOn} onchange={() => (dirty = true)} /> El mismo día a las</label>
		<TimeField class="input mono time" bind:value={day} oninput={() => (dirty = true)} disabled={!dayOn} aria-label="Hora del aviso del mismo día" />
	</div>
	<p class="small muted lead">Si un examen es antes de esa hora, el aviso del mismo día llega hora y media antes de que empiece.</p>
	<div class="row-end">
		<button class="btn btn-dark" disabled={!dirty} onclick={save}><Icon name="check" size={16} />Guardar</button>
	</div>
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
	.field {
		max-width: 420px;
	}
	.err {
		color: var(--danger-ink);
		margin: 0;
	}
	.preview {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.preview ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		border: 1px solid var(--line);
		border-radius: 16px;
		overflow: hidden;
	}
	.preview li {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 2px 10px;
		align-items: center;
		padding: 10px 14px;
		border-top: 1px solid var(--line);
	}
	.preview li:first-child {
		border-top: 0;
	}
	.t {
		font-size: 14px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.when {
		grid-column: 2;
	}
	.preview p {
		margin: 0;
	}
	.kind {
		font-size: 11px;
		font-weight: 600;
		padding: 2px 8px;
		border-radius: 99px;
		background: var(--chip);
		align-self: start;
		margin-top: 1px;
	}
	.kind.exam {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.kind.entrega {
		background: var(--blue-bg);
		color: var(--blue-ink);
	}
	.rows {
		display: grid;
		grid-template-columns: auto 130px;
		gap: 10px 14px;
		align-items: center;
		justify-content: start;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px;
	}
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	.uni-opt {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		margin-top: 10px;
		font-size: 14px;
		line-height: 1.45;
	}
	.uni-opt .check {
		flex: none;
		margin-top: 2px;
	}
</style>
