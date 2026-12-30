<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import WeekGrid from './WeekGrid.svelte';
	import PlanCallDialog from '#lib/components/PlanCallDialog.svelte';
	import { api } from '#lib/api.ts';
	import WidgetNote from '#lib/components/WidgetNote.svelte';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, daysBetween, DAY_LETTER, DAY_NAMES, DAY_SHORT, longDate, shortDate } from '#lib/time.ts';
	import type { CalEvent } from '#lib/server/integrations/google.ts';

	let { data } = $props();

	// Organizar los próximos días hablando con TARS, y deshacer lo que se apuntó
	let planOpen = $state(false);
	let sure = $state(false);
	let undoing = $state(false);
	async function undoPlan(id: string) {
		if (!sure) {
			sure = true;
			return;
		}
		undoing = true;
		try {
			await api(`/api/actions/${id}/undo`, { body: {} });
			ui.toast('Quitado del calendario');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			undoing = false;
			sure = false;
		}
	}

	// Subir un .ics (lo que exportas de Outlook): va al calendario de PUSH_CALENDAR_ID, sin duplicar
	let icsInput: HTMLInputElement | undefined = $state();
	let pushing = $state(false);
	async function pushIcs(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		pushing = true;
		try {
			const res = await fetch('/api/push', { method: 'POST', headers: { 'content-type': 'text/calendar' }, body: file });
			const r = await res.json().catch(() => null);
			if (!res.ok) throw new Error(r?.message ?? `Error ${res.status}`);
			const parts = [
				r.added ? `${r.added} ${r.added === 1 ? 'nuevo' : 'nuevos'}` : '',
				r.updated ? `${r.updated} ${r.updated === 1 ? 'cambiado' : 'cambiados'}` : '',
				r.removed ? `${r.removed} ${r.removed === 1 ? 'quitado' : 'quitados'}` : '',
				r.skipped ? `${r.skipped} ya estaban` : ''
			].filter(Boolean);
			ui.toast(parts.length ? parts.join(' · ') : 'No había nada');
			if (r.errors?.length) ui.error(`${r.errors.length} no han entrado: ${r.errors[0].title} (${r.errors[0].error})`);
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			pushing = false;
		}
	}

	const VIEWS = [
		{ id: 'semana', label: 'Semana' },
		{ id: 'horario', label: 'Horario' },
		{ id: 'mes', label: 'Mes' },
		{ id: 'agenda', label: 'Agenda' }
	] as const;
	type View = (typeof VIEWS)[number]['id'];

	const href = (view: View, d?: string) => {
		const p = new URLSearchParams();
		if (view !== 'semana') p.set('v', view);
		if (d) p.set('d', d);
		const q = p.toString();
		return q ? `?${q}` : '/calendario';
	};

	const all = $derived(data.agenda.status === 'ok' ? data.agenda.data : []);
	function onDay(e: CalEvent, date: string) {
		return e.allDay ? e.start <= date && date < e.end : e.start.slice(0, 10) === date;
	}
	const eventsOn = (date: string) => all.filter((e) => onDay(e, date));
	const timeOf = (e: CalEvent) => (e.allDay ? 'Todo el día' : `${e.start.slice(11, 16)}–${e.end.slice(11, 16)}`);
	const edit = (e: CalEvent) => (ui.eventDialog = { mode: 'edit', event: e });
	const add = (date?: string) => (ui.eventDialog = date ? { mode: 'new', date } : { mode: 'new' });

	// Semana: en tarjetas, sin el calendario del trabajo (son demasiadas reuniones; esas, en Horario)
	const isWork = (e: CalEvent) => !!data.workCal && e.calendarId === data.workCal;
	const workCount = $derived(data.view === 'semana' ? all.filter(isWork).length : 0);
	const days = $derived(
		Array.from({ length: 7 }, (_, i) => {
			const date = addDays(data.from, i);
			return { date, name: DAY_NAMES[i], events: eventsOn(date).filter((e) => !isWork(e)) };
		})
	);

	// Mes
	const monthKey = $derived(data.base.slice(0, 7));
	const firstOfMonth = $derived(monthKey + '-01');
	const monthName = $derived.by(() => {
		const [y, m] = monthKey.split('-').map(Number);
		const s = new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, 15)));
		return s.charAt(0).toUpperCase() + s.slice(1);
	});
	const cells = $derived(
		Array.from({ length: daysBetween(data.from, data.to) + 1 }, (_, i) => {
			const date = addDays(data.from, i);
			return { date, inMonth: date.slice(0, 7) === monthKey, events: eventsOn(date) };
		})
	);
	const MAX_CHIPS = 3;
	// En el móvil no caben los títulos: puntos en la cuadrícula y la lista del día que toques debajo
	let picked = $state<string | null>(null);
	const selected = $derived(
		picked && picked.slice(0, 7) === monthKey ? picked : data.today.slice(0, 7) === monthKey ? data.today : firstOfMonth
	);

	// Agenda
	const groups = $derived(
		Array.from({ length: daysBetween(data.from, data.to) + 1 }, (_, i) => addDays(data.from, i))
			.map((date) => ({ date, events: eventsOn(date) }))
			.filter((g) => g.events.length)
	);
	function dayLabel(date: string) {
		const n = daysBetween(data.today, date);
		const s = longDate(date);
		const nice = s.charAt(0).toUpperCase() + s.slice(1);
		return n === 0 ? `Hoy · ${nice}` : n === 1 ? `Mañana · ${nice}` : nice;
	}

	const view = $derived(data.view as View);
	const nav = $derived.by(() => {
		if (view === 'mes') {
			const prev = addDays(firstOfMonth, -1).slice(0, 8) + '01';
			const next = addDays(firstOfMonth, 32).slice(0, 8) + '01';
			return { prev, next, label: monthName, unit: 'Mes' };
		}
		if (view === 'agenda') {
			const n = daysBetween(data.from, data.to) + 1;
			return { prev: addDays(data.from, -n), next: addDays(data.from, n), label: `${shortDate(data.from)} – ${shortDate(data.to)}`, unit: 'Periodo' };
		}
		return { prev: addDays(data.from, -7), next: addDays(data.from, 7), label: `${shortDate(data.from)} – ${shortDate(data.to)}`, unit: 'Semana' };
	});
	const addAt = (date: string, time: string) => (ui.eventDialog = { mode: 'new', date, time });
	const now = Date.now();
	const isPast = (e: CalEvent) => !e.allDay && new Date(e.end).getTime() < now;
</script>

<svelte:head><title>Calendario · dash.</title></svelte:head>

<div class="head">
	<div>
		<h1 class="serif">Calendario</h1>
		<span class="muted">{nav.label}{#if workCount}&nbsp;·&nbsp;<a class="work-note" href={href('horario', data.base === data.today ? undefined : data.base)}>{workCount} del trabajo, en Horario</a>{/if}</span>
	</div>
	<div class="nav">
		<div class="seg" role="group" aria-label="Vista">
			{#each VIEWS.filter((v) => v.id !== 'horario' || data.features.horario) as v (v.id)}
				<a href={href(v.id, view === v.id || data.base === data.today ? undefined : data.base)} aria-current={view === v.id ? 'page' : undefined}>{v.label}</a>
			{/each}
		</div>
		<a class="btn btn-icon" href={href(view, nav.prev)} aria-label="{nav.unit} anterior"><Icon name="back" /></a>
		<a class="btn" href={href(view)}>Hoy</a>
		<a class="btn btn-icon" href={href(view, nav.next)} aria-label="{nav.unit} siguiente"><Icon name="next" /></a>
		{#if data.push}
			<button class="btn btn-icon" onclick={() => icsInput?.click()} disabled={pushing} aria-label="Subir .ics" title="Subir .ics"><Icon name={pushing ? 'refresh' : 'upload'} /></button>
			<input bind:this={icsInput} type="file" accept=".ics,text/calendar" hidden onchange={pushIcs} />
		{/if}
		{#if data.flags.call}
			<button class="btn" onclick={() => (planOpen = true)} disabled={data.agenda.status !== 'ok'}><Icon name="phone" size={16} />Organizar</button>
		{/if}
		<button class="btn btn-dark" onclick={() => add()} disabled={data.agenda.status !== 'ok'} aria-label="Añadir evento"><Icon name="plus" size={16} /><span class="add-label">Evento</span></button>
	</div>
</div>

{#if data.flags.call}<PlanCallDialog bind:open={planOpen} />{/if}

{#if data.plan}
	<section class="plan card">
		<span class="p-ic"><Icon name="check" size={16} /></span>
		<div class="p-tx">
			<b>Lo que acordaste con TARS</b>
			<span class="muted" translate="no">{data.plan.items.join(' · ')}</span>
		</div>
		<button class="btn btn-sm" class:btn-danger={sure} onclick={() => undoPlan(data.plan!.id)} onblur={() => (sure = false)} disabled={undoing}>{undoing ? 'Quitando…' : sure ? '¿Quitar todo?' : 'Deshacer'}</button>
	</section>
{/if}

{#if data.agenda.status === 'off'}
	<WidgetNote status="off" text={data.agenda.hint} href="/ajustes/integraciones" />
{:else if data.agenda.status === 'error'}
	<WidgetNote status="error" text={data.agenda.message} />
{:else if view === 'mes'}
	<div class="month card">
		<div class="mhead">
			{#each DAY_SHORT as n, i (n)}<span><span class="long">{n}</span><span class="short">{DAY_LETTER[i]}</span></span>{/each}
		</div>
		<div class="mgrid">
			{#each cells as c (c.date)}
				<div class="cell" class:out={!c.inMonth} class:today={c.date === data.today} class:sel={c.date === selected}>
					<button class="cnum" onclick={() => (picked = c.date)} aria-label={longDate(c.date)}>
						<span>{Number(c.date.slice(8))}</span>
						{#if c.events.length}
							<span class="dots" aria-hidden="true">
								{#each c.events.slice(0, 4) as e (e.id)}<i style="background: {e.color ?? 'var(--ink)'}"></i>{/each}
							</span>
						{/if}
					</button>
					<div class="chips">
						{#each c.events.slice(0, MAX_CHIPS) as e (e.id)}
							<button class="chip" class:allday={e.allDay} class:past={isPast(e)} onclick={() => edit(e)} title="{e.title} · {timeOf(e)}">
								{#if e.allDay}
									<span class="fill" style="background: {e.color ?? 'var(--ink)'}"></span>
								{:else}
									<i style="background: {e.color ?? 'var(--ink)'}"></i><span class="mono tm">{e.start.slice(11, 16)}</span>
								{/if}
								<span class="ct" translate="no">{e.title}</span>
							</button>
						{/each}
						{#if c.events.length > MAX_CHIPS}
							<a class="more" href={href('semana', c.date)}>{c.events.length - MAX_CHIPS} más</a>
						{/if}
					</div>
					<button class="cadd" onclick={() => add(c.date)} aria-label="Añadir evento el {longDate(c.date)}"><Icon name="plus" size={12} /></button>
				</div>
			{/each}
		</div>
	</div>

	<section class="picked card">
		<header>
			<span class="dn">{dayLabel(selected)}</span>
			<button class="btn btn-icon" onclick={() => add(selected)} aria-label="Añadir evento"><Icon name="plus" size={16} /></button>
		</header>
		{#each eventsOn(selected) as e (e.id)}
			<button class="row" class:past={isPast(e)} onclick={() => edit(e)}>
				<span class="when">{#if e.allDay}Todo el día{:else}<span class="mono">{e.start.slice(11, 16)}</span><span class="mono end">{e.end.slice(11, 16)}</span>{/if}</span>
				<span class="bar" style="background: {e.color ?? 'var(--ink)'}"></span>
				<span class="what"><span class="t" translate="no">{e.title}</span>{#if e.location}<span class="m" translate="no">{e.location}</span>{/if}</span>
			</button>
		{:else}
			<p class="muted small">Nada este día.</p>
		{/each}
	</section>
{:else if view === 'agenda'}
	<div class="agenda">
		{#each groups as g (g.date)}
			<section class="aday card" class:today={g.date === data.today}>
				<header>
					<span class="dn">{dayLabel(g.date)}</span>
					<button class="btn btn-icon" onclick={() => add(g.date)} aria-label="Añadir evento el {longDate(g.date)}"><Icon name="plus" size={16} /></button>
				</header>
				{#each g.events as e (e.id)}
					<button class="row" class:past={isPast(e)} onclick={() => edit(e)}>
						<span class="when">{#if e.allDay}Todo el día{:else}<span class="mono">{e.start.slice(11, 16)}</span><span class="mono end">{e.end.slice(11, 16)}</span>{/if}</span>
						<span class="bar" style="background: {e.color ?? 'var(--ink)'}"></span>
						<span class="what">
							<span class="t" translate="no">{e.title}</span>
							{#if e.location || e.calendarName}<span class="m">{[e.location, e.calendarName].filter(Boolean).join(' · ')}</span>{/if}
						</span>
					</button>
				{/each}
			</section>
		{:else}
			<p class="empty muted">Nada en el calendario entre {shortDate(data.from)} y {shortDate(data.to)}.</p>
		{/each}
	</div>
{:else if view === 'horario'}
	<WeekGrid days={days.map((d) => ({ date: d.date, name: d.name }))} events={all} today={data.today} onedit={edit} onadd={addAt} />
{:else}
	<div class="week">
		{#each days as d (d.date)}
			<section class="day card" class:today={d.date === data.today}>
				<header>
					<span class="dn">{d.name}</span>
					<span class="num serif">{Number(d.date.slice(8))}</span>
				</header>
				<div class="evs">
					{#each d.events as e (e.id)}
						<button class="ev" class:allday={e.allDay} class:past={isPast(e)} onclick={() => edit(e)}>
							<span class="bar" style="background: {e.color ?? 'var(--ink)'}"></span>
							<span class="t" translate="no">{e.title}</span>
							<span class="m mono">{timeOf(e)}</span>
							{#if e.location}<span class="m" translate="no">{e.location}</span>{/if}
						</button>
					{/each}
					<button class="add" onclick={() => add(d.date)} aria-label="Añadir evento el {d.name}">
						<Icon name="plus" size={14} />
					</button>
				</div>
			</section>
		{/each}
	</div>
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.work-note {
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.work-note:hover {
		color: var(--ink);
	}
	.nav {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		align-items: center;
	}
	.plan {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 16px;
		border-radius: 22px;
	}
	.p-ic {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 11px;
		background: var(--accent);
		color: #15161a;
		flex-shrink: 0;
	}
	.p-tx {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 13.5px;
		line-height: 1.45;
	}
	.p-tx b {
		font-weight: 600;
	}
	.plan .btn {
		flex-shrink: 0;
	}
	.week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 12px;
	}
	.day {
		padding: 16px;
		border-radius: 22px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-height: 360px;
	}
	.day.today {
		background: var(--hero);
		color: var(--hero-ink);
		border-color: var(--hero);
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.dn {
		font-size: 13px;
		font-weight: 600;
	}
	.num {
		font-size: 34px;
		line-height: 1;
	}
	.today .num {
		color: var(--accent);
	}
	.evs {
		display: flex;
		flex-direction: column;
		gap: 8px;
		flex: 1;
	}
	.ev {
		position: relative;
		text-align: left;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		border-radius: 12px;
		padding: 10px 10px 10px 14px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		overflow: hidden;
	}
	.today .ev {
		background: var(--hero-chip);
		color: var(--hero-ink);
	}
	.ev.past {
		opacity: 0.5;
	}
	.bar {
		position: absolute;
		left: 0;
		top: 8px;
		bottom: 8px;
		width: 3px;
		border-radius: 0 3px 3px 0;
	}
	.t {
		font-size: 13px;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.m {
		font-size: 11px;
		opacity: 0.7;
	}
	.add {
		margin-top: auto;
		height: 34px;
		border: 1.5px dashed var(--line);
		border-radius: 12px;
		background: transparent;
		color: var(--muted);
		display: grid;
		place-items: center;
		opacity: 0;
		transition: opacity 0.15s;
	}
	.today .add {
		border-color: var(--hero-line);
		color: var(--hero-muted);
	}
	.day:hover .add,
	.add:focus-visible {
		opacity: 1;
	}
	@media (max-width: 1100px) {
		.week {
			grid-template-columns: 1fr;
		}
		.day {
			min-height: 0;
			flex-direction: row;
			align-items: flex-start;
			gap: 16px;
		}
		.day header {
			flex-direction: column;
			width: 56px;
			flex-shrink: 0;
		}
		.add {
			opacity: 1;
			margin-top: 0;
		}
		h1 {
			font-size: 40px;
		}
	}
	/* Selector de vista */
	.seg {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 99px;
		background: var(--card);
		border: 1px solid var(--line);
	}
	.seg a {
		font-size: 13.5px;
		color: var(--muted);
		padding: 9px 14px;
		border-radius: 99px;
		text-decoration: none;
	}
	.seg a[aria-current='page'] {
		background: var(--ink);
		color: var(--bg);
		font-weight: 600;
	}

	/* Mes */
	.month {
		padding: 10px;
		border-radius: 22px;
	}
	.mhead,
	.mgrid {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
	}
	.mhead span {
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
		text-transform: capitalize;
		padding: 4px 8px 8px;
	}
	.mhead .short {
		display: none;
	}
	.mgrid {
		gap: 4px;
	}
	.cell {
		position: relative;
		min-height: 118px;
		border-radius: 14px;
		padding: 6px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		background: var(--chip);
		min-width: 0;
	}
	.cell.out {
		background: transparent;
		opacity: 0.45;
	}
	.cell.today {
		background: var(--hero);
		color: var(--hero-ink);
	}
	.cnum {
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 13px;
		font-weight: 600;
		text-align: left;
		padding: 2px 4px;
		cursor: default;
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.cell.today .cnum span:first-child {
		color: var(--accent);
	}
	.dots {
		display: none;
		gap: 3px;
	}
	.dots i,
	.chip i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		flex-shrink: 0;
	}
	.chips {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}
	.chip {
		position: relative;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 12px;
		display: flex;
		align-items: center;
		gap: 5px;
		padding: 3px 6px;
		border-radius: 7px;
		text-align: left;
		min-width: 0;
		overflow: hidden;
	}
	.chip:hover {
		background: var(--card);
	}
	.cell.today .chip:hover {
		background: var(--hero-chip);
	}
	.chip.allday {
		font-weight: 600;
	}
	.chip .fill {
		position: absolute;
		inset: 0;
		opacity: 0.18;
		pointer-events: none;
	}
	.chip.past {
		opacity: 0.5;
	}
	.tm {
		font-size: 11px;
		opacity: 0.7;
		flex-shrink: 0;
	}
	.ct {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		position: relative;
	}
	.more {
		font-size: 11.5px;
		font-weight: 600;
		color: inherit;
		opacity: 0.7;
		padding: 0 6px;
	}
	.cadd {
		position: absolute;
		top: 6px;
		right: 6px;
		width: 22px;
		height: 22px;
		border: 0;
		border-radius: 8px;
		background: transparent;
		color: inherit;
		display: grid;
		place-items: center;
		opacity: 0;
		transition: opacity 0.15s;
	}
	.cell:hover .cadd,
	.cadd:focus-visible {
		opacity: 0.7;
	}
	.picked {
		display: none;
	}

	/* Agenda (y lista del día en el móvil) */
	.agenda {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.aday,
	.picked {
		padding: 14px 16px;
		border-radius: 22px;
		flex-direction: column;
		gap: 6px;
	}
	.aday {
		display: flex;
	}
	.aday.today {
		border-color: var(--ink);
	}
	.aday header,
	.picked header {
		align-items: center;
	}
	.row {
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		display: grid;
		grid-template-columns: 64px 3px 1fr;
		gap: 12px;
		align-items: stretch;
		padding: 8px 6px;
		border-radius: 12px;
	}
	.row:hover {
		background: var(--chip);
	}
	.row.past {
		opacity: 0.5;
	}
	.row .bar {
		position: static;
		width: 3px;
		border-radius: 3px;
	}
	.when {
		font-size: 12px;
		color: var(--muted);
		padding-top: 1px;
		display: flex;
		flex-direction: column;
		gap: 2px;
		line-height: 1.3;
	}
	.when .mono:first-child {
		color: var(--ink);
		font-size: 13px;
	}
	.when .end {
		opacity: 0.8;
	}
	.what {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.what .t {
		font-size: 14px;
	}
	.empty {
		padding: 24px 4px;
	}
	@media (max-width: 760px) {
		.month {
			padding: 6px;
		}
		.mhead .long {
			display: none;
		}
		.mhead .short {
			display: inline;
		}
		.mhead span {
			text-align: center;
			padding: 4px 0 6px;
		}
		.mgrid {
			gap: 2px;
		}
		.cell {
			min-height: 52px;
			padding: 2px;
			border-radius: 10px;
		}
		.cell.sel:not(.today) {
			outline: 2px solid var(--ink);
			outline-offset: -2px;
		}
		.cnum {
			cursor: pointer;
			align-items: center;
			height: 100%;
			padding: 6px 0;
		}
		.dots {
			display: flex;
		}
		.chips,
		.cadd {
			display: none;
		}
		.picked {
			display: flex;
		}
		.row {
			grid-template-columns: 52px 3px 1fr;
			gap: 10px;
		}
		.nav {
			width: 100%;
		}
		.seg {
			flex-basis: 100%;
		}
		.seg a {
			flex: 1;
			text-align: center;
		}
		.nav .btn-dark {
			margin-left: auto;
			width: 44px;
			padding: 0;
			justify-content: center;
		}
		.add-label {
			display: none;
		}
	}
</style>
