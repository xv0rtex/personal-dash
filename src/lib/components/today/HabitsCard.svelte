<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '../Icon.svelte';
	import Heatmap from '../Heatmap.svelte';
	import type { HabitView, HeatCell } from '#lib/server/habits.ts';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { formatDuration, localParts, shortDate } from '#lib/time.ts';
	import { fmtHabitProgress } from '#lib/habit-fmt.ts';

	let {
		habits,
		heatmap
	}: { habits: HabitView[]; heatmap: HeatCell[] } = $props();
	let weeksShown = $state(12);

	let optimistic = $state<Record<number, boolean>>({});
	const isDone = (h: HabitView) => optimistic[h.id] ?? h.doneToday;
	const scheduled = $derived(habits.filter((h) => h.scheduledToday));
	const doneCount = $derived(scheduled.filter(isDone).length);

	async function toggle(h: HabitView) {
		optimistic[h.id] = !isDone(h);
		try {
			await api(`/api/habits/${h.id}/toggle`, { body: {} });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			delete optimistic[h.id];
		}
	}

	const today = localParts().date;
	// «lun 13 oct · 7 h 41 min de 7 h 30 min» al pasar por un día de la semana
	const weekTip = (h: HabitView, w: HabitView['week'][number]) => {
		const day = w.isToday ? 'Hoy' : shortDate(w.date);
		if (h.kind === 'bool') return `${day} · ${w.done ? 'hecho' : w.scheduled ? 'sin hacer' : h.weekly ? 'descanso' : 'no tocaba'}`;
		return `${day} · ${w.value ? fmtHabitProgress(h, w.value) : w.scheduled ? 'sin datos' : 'no tocaba'}`;
	};
	// Lo que llevas de un hábito de cantidad o tiempo, para rellenar la barra a medias
	const partial = (h: HabitView, v: number | null) => (h.kind !== 'bool' && h.goal && v ? Math.min(99, Math.round((v / h.goal) * 100)) : 0);

	function detail(h: HabitView) {
		if (h.weekly) {
			// Marcar o desmarcar hoy se nota al momento, sin esperar al servidor
			const n = h.weekDone + Number(isDone(h)) - Number(h.doneToday);
			return `${n} de ${h.weekly} ${h.booked && !isDone(h) ? 'esta semana · hoy toca' : 'esta semana'}`;
		}
		const streak = h.streak > 0 ? `Racha de ${h.streak} ${h.streak === 1 ? 'día' : 'días'}` : 'Sin racha';
		if (h.kind === 'time' && h.goal) {
			const v = h.today ? ` · ${formatDuration(h.today)} de ${formatDuration(h.goal)}` : ` · objetivo ${formatDuration(h.goal)}`;
			return streak + v;
		}
		if (h.kind === 'count' && h.goal) return `${streak} · ${h.today ?? 0}/${h.goal} ${h.unit ?? ''}`;
		if (!h.scheduledToday) return `${streak} · hoy descansa`;
		return streak;
	}
</script>

<section class="card habits" aria-label="Hábitos">
	<div class="card-head">
		<h2 class="card-title"><a href="/objetivos">Hábitos</a></h2>
		<span class="small muted">{doneCount} de {scheduled.length} hoy</span>
	</div>

	<div class="list">
		{#each habits as h (h.id)}
			<div class="habit" class:rest={!h.scheduledToday && !(h.weekly && h.weekDone < h.weekly)}>
				<button class="tick" class:on={isDone(h)} onclick={() => toggle(h)} aria-pressed={isDone(h)} aria-label={(isDone(h) ? 'Desmarcar ' : 'Marcar ') + h.name}>
					<Icon name="check" size={16} stroke={2.6} />
				</button>
				<div class="info">
					<span class="name" translate="no">{h.name}</span>
					<span class="det">{detail(h)}</span>
				</div>
				<div class="week">
					{#each h.week as w, wi}
						{@const tip = weekTip(h, w)}
						<span
							class:done={w.done}
							class:off={!w.scheduled}
							class:now={w.isToday}
							class:part={!w.done && partial(h, w.value) > 0}
							class:tip-end={wi >= 5}
							style:--p="{partial(h, w.value)}%"
							data-tip={tip || null}
							role={tip ? 'img' : null}
							aria-label={tip || null}
						></span>
					{/each}
				</div>
			</div>
		{:else}
			<p class="muted small">Aún no tienes hábitos. <a href="/ajustes/habitos">Crea el primero</a>.</p>
		{/each}
	</div>

	{#if heatmap.length}
		<div class="hm">
			<span class="tiny muted">Últimas {weeksShown} semanas</span>
			<Heatmap cells={heatmap} max={17} gap={3} fit bind:shown={weeksShown} />
		</div>
	{/if}
</section>

<style>
	.habits {
		display: flex;
		flex-direction: column;
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.habit {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.habit.rest {
		opacity: 0.6;
	}
	.tick {
		width: 42px;
		height: 42px;
		border-radius: 13px;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		background: var(--card);
		color: var(--dash);
		border: 1.5px dashed var(--dash);
		transition:
			transform 0.15s cubic-bezier(0.3, 1.6, 0.5, 1),
			background 0.15s;
	}
	.tick:active {
		transform: scale(0.9);
	}
	.tick.on {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border: 1.5px solid var(--pop-bg);
	}
	.info {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.name {
		font-size: 14px;
		font-weight: 600;
	}
	.det {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.week {
		display: flex;
		gap: 4px;
	}
	.week span {
		width: 10px;
		height: 22px;
		border-radius: 4px;
		background: var(--heat-0);
	}
	.week span.off {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--line);
	}
	.week span.done {
		background: var(--ink);
	}
	.week span.now.done {
		background: var(--accent);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ink) 25%, transparent);
	}
	.week span.now:not(.done) {
		box-shadow: inset 0 0 0 1.5px var(--ink);
	}
	.week span.part {
		background: linear-gradient(to top, color-mix(in srgb, var(--ink) 45%, transparent) var(--p), var(--heat-0) var(--p));
	}
	.week span[data-tip] {
		cursor: default;
		outline: none;
	}
	.hm {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 18px;
		padding-top: 14px;
		border-top: 1px solid var(--line-soft);
	}
</style>
