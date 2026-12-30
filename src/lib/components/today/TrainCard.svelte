<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// El entreno en Hoy: qué toca (correr, gym o descanso) y cómo va la semana
	import type { TrainToday } from '#lib/server/training.ts';
	import { DAY_LETTER, formatDuration, longDate, shortDate, weekdayOf } from '#lib/time.ts';

	let { train }: { train: TrainToday } = $props();
	const t = $derived(train.days.find((d) => d.today)!);
	const next = $derived(train.next);
	const running = $derived(!!t.run && !t.run.done);
	const gymDue = $derived(t.gym?.state === 'due');
	const title = $derived(running ? t.run!.title : gymDue ? (t.gym!.routine ?? 'Gym') : t.run?.done || t.gym?.state === 'done' ? 'Hecho por hoy' : 'Descanso');
	const lead = $derived(running && gymDue ? `Hoy, correr y gym${t.gym!.routine ? ` (${t.gym!.routine})` : ''}${t.gym!.start ? ` a las ${t.gym!.start}` : ''}` : running ? 'Hoy toca correr' : gymDue ? `Hoy, gym${t.gym!.start ? ` a las ${t.gym!.start}` : ''}` : 'Entreno de hoy');
	const what = (d: TrainToday['days'][number]) => [d.run ? `correr${d.run.done ? ' (hecho)' : ''}` : '', d.gym && d.gym.state !== 'missed' ? `gym${d.gym.state === 'done' ? ' (hecho)' : d.gym.state === 'optional' ? ' opcional' : ''}${d.gym.routine ? `: ${d.gym.routine}` : ''}` : ''].filter(Boolean).join(' y ') || 'descanso';
</script>

<section class="card run" aria-label="Entreno">
	<a href="/entreno">
		<span class="txt">
			<span class="small muted">{lead}</span>
			<span class="serif what">{title}</span>
		</span>
		<span class="meta small muted">
			{#if train.paused}<span>Correr, en pausa</span>
			{:else if next && running}<span>{formatDuration(next.minutes)} en total</span>
			{:else if next}<span>Correr, {next.late ? 'pendiente' : next.days === 1 ? 'mañana' : shortDate(next.date)}</span><span>{next.title}</span>{/if}
		</span>
		<span class="dots">
			{#each train.days as d (d.date)}
				{@const done = d.run?.done || d.gym?.state === 'done'}
				<i class:done class:now={d.today && !done} class:due={!done && !d.past && (d.run || d.gym?.state === 'due')} role="img" aria-label="{longDate(d.date)}: {what(d)}" data-tip={what(d)}>{DAY_LETTER[weekdayOf(d.date)]}</i>
			{/each}
		</span>
	</a>
	{#if train.legs}<p class="small">{train.legs}</p>{/if}
	{#if train.advice}<p class="small"><strong>{train.advice.title}.</strong> {train.advice.text}</p>{/if}
</section>

<style>
	a {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 14px 32px;
		color: var(--ink);
		text-decoration: none;
	}
	.txt {
		flex: 1 1 220px;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.what {
		font-size: 34px;
		line-height: 1.05;
	}
	.meta {
		display: grid;
		gap: 2px;
	}
	.dots {
		display: flex;
		gap: 6px;
	}
	.dots i {
		width: 34px;
		height: 34px;
		border-radius: 11px;
		display: grid;
		place-items: center;
		font-style: normal;
		font-size: 12.5px;
		font-weight: 600;
		color: var(--muted);
		border: 1.5px solid transparent;
	}
	.dots i.due {
		border-color: var(--dash);
	}
	.dots i.now {
		border: 1.5px solid var(--ink);
		color: var(--ink);
	}
	.dots i.done {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border: 0;
	}
	p {
		margin: 14px 0 0;
		padding-top: 14px;
		border-top: 1px solid var(--line-soft);
		line-height: 1.5;
	}
	@media (max-width: 899px) {
		.meta {
			flex: 1;
		}
	}
</style>
