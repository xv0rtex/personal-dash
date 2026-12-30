<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { CalEvent } from '#lib/server/integrations/google.ts';
	import type { Widget } from '#lib/server/cache.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, DAY_SHORT, weekdayOf } from '#lib/time.ts';

	/** `max`: cuántos eventos como mucho (primero lo que queda); el resto, en Calendario */
	let { agenda, today, max = Infinity }: { agenda: Widget<CalEvent[]>; today: string; max?: number } = $props();

	let selected = $state('');
	$effect(() => {
		selected = today;
	});

	const monday = $derived(addDays(today, -weekdayOf(today)));
	const days = $derived(
		Array.from({ length: 7 }, (_, i) => {
			const date = addDays(monday, i);
			const count = agenda.status === 'ok' ? agenda.data.filter((e) => onDay(e, date)).length : 0;
			return { date, name: DAY_SHORT[i], num: Number(date.slice(8)), count };
		})
	);

	function onDay(e: CalEvent, date: string) {
		if (!e.allDay) return e.start.slice(0, 10) === date;
		return e.start <= date && date < e.end; // fin exclusivo en días completos
	}

	const events = $derived(agenda.status === 'ok' ? agenda.data.filter((e) => onDay(e, selected)) : []);
	const allDay = $derived(events.filter((e) => e.allDay));
	const timed = $derived(events.filter((e) => !e.allDay));
	const now = Date.now();
	const shownAll = $derived(allDay.slice(0, max));
	const shown = $derived.by(() => {
		const room = Math.max(0, max - shownAll.length);
		if (timed.length <= room) return timed;
		// Lo que ya ha pasado no ocupa sitio; si ya ha pasado todo, se queda lo último
		const past = timed.filter((e) => new Date(e.end).getTime() < now).length;
		const from = Math.min(past, timed.length - 1);
		return timed.slice(from, from + room);
	});
	const rest = $derived(events.length - shownAll.length - shown.length);
	const nextId = $derived(timed.find((e) => new Date(e.end).getTime() > now)?.id);

	const phase = (e: CalEvent) =>
		new Date(e.end).getTime() < now ? 'past' : e.id === nextId ? 'next' : 'later';
</script>

<section class="card agenda" aria-label="Agenda">
	<div class="card-head">
		<h2 class="card-title"><a href="/calendario">Agenda</a></h2>
		<button class="pill" onclick={() => (ui.eventDialog = { mode: 'new', date: selected })} disabled={agenda.status !== 'ok'}>
			<Icon name="plus" size={14} />Evento
		</button>
	</div>

	{#if agenda.status === 'off'}
		<WidgetNote status="off" text={agenda.hint} href="/ajustes/integraciones" />
	{:else if agenda.status === 'error'}
		<WidgetNote status="error" text={agenda.message} />
	{:else}
		<div class="days" role="tablist" aria-label="Días de la semana">
			{#each days as d}
				<button
					role="tab"
					aria-selected={d.date === selected}
					class:sel={d.date === selected}
					class:today={d.date === today}
					onclick={() => (selected = d.date)}
				>
					<span class="dn">{d.name}</span>
					<span class="num">{d.num}</span>
					<span class="marks">{#each Array(Math.min(3, d.count)) as _}<i></i>{/each}</span>
				</button>
			{/each}
		</div>

		<div class="list">
			{#each shownAll as e (e.id)}
				<button class="allday" onclick={() => (ui.eventDialog = { mode: 'edit', event: e })}>
					<span class="dot" style="background: {e.color ?? 'var(--ink)'}"></span>{e.title}
				</button>
			{/each}
			{#each shown as e (e.id)}
				<div class="row">
					<span class="time mono">{e.start.slice(11, 16)}</span>
					<button class="ev {phase(e)}" onclick={() => (ui.eventDialog = { mode: 'edit', event: e })}>
						<span class="t" translate="no">{e.title}</span>
						<span class="m">
							{e.start.slice(11, 16)} – {e.end.slice(11, 16)}{e.location ? ` · ${e.location}` : ''}
						</span>
					</button>
				</div>
			{:else}
				{#if allDay.length === 0}
					<p class="empty serif">Día despejado</p>
				{/if}
			{/each}
			{#if rest > 0}<a class="more small muted" href="/calendario">{rest} más</a>{/if}
		</div>
	{/if}
</section>

<style>
	.agenda {
		display: flex;
		flex-direction: column;
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
	.days {
		display: flex;
		gap: 6px;
		margin-bottom: 16px;
	}
	.days button {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 8px 0 6px;
		border-radius: 14px;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		min-width: 0;
		transition: background 0.15s;
	}
	.days button.today:not(.sel) {
		box-shadow: inset 0 0 0 1.5px var(--ink);
	}
	.days button.sel {
		background: var(--ink);
		color: var(--bg);
	}
	.dn {
		font-size: 11px;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		opacity: 0.7;
	}
	.num {
		font-size: 16px;
		font-weight: 600;
	}
	.marks {
		display: flex;
		gap: 2px;
		height: 4px;
	}
	.marks i {
		width: 4px;
		height: 4px;
		border-radius: 9px;
		background: currentColor;
		opacity: 0.6;
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.allday {
		display: flex;
		align-items: center;
		gap: 8px;
		border: 1px dashed var(--line);
		background: transparent;
		border-radius: 12px;
		padding: 8px 12px;
		font-size: 13px;
		font-weight: 500;
		text-align: left;
	}
	.row {
		display: flex;
		gap: 14px;
		align-items: stretch;
	}
	.time {
		font-size: 13px;
		color: var(--muted);
		width: 44px;
		padding-top: 12px;
		flex-shrink: 0;
	}
	.ev {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 12px 14px;
		border-radius: 16px;
		border: 0;
		text-align: left;
		background: var(--chip);
		color: var(--ink);
		transition: transform 0.12s;
	}
	.ev:active {
		transform: scale(0.99);
	}
	.ev.next {
		background: var(--pop-bg);
		color: var(--pop-text);
	}
	.ev.past {
		opacity: 0.5;
	}
	.t {
		font-size: 14px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.m {
		font-size: 13px;
		opacity: 0.75;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.more {
		padding-left: 58px;
	}
	.empty {
		margin: 8px 0 0;
		font-size: 28px;
		color: var(--muted);
	}
</style>
