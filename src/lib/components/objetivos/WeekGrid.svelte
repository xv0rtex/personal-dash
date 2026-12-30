<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Nueve meses atrás y tres adelante: una fila por hábito y una casilla por semana. Va sobre fondo oscuro.
	import type { progressView } from '#lib/server/objetivos.ts';

	let { progress }: { progress: ReturnType<typeof progressView> } = $props();
	const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
</script>

<div class="grid" style:--weeks={progress.weeks}>
	<div class="months" aria-hidden="true">
		{#each progress.months as m (m.week)}<span data-month style:grid-column="{m.week + 1} / span {Math.min(4, progress.weeks - m.week)}">{MONTHS[m.month - 1]}</span>{/each}
	</div>
	{#each progress.rows as r (r.id)}
		<span class="name" translate="no">{r.name}</span>
		<div class="weeks" role="img" aria-label="{r.name}: {r.done} de {r.of} semanas cumplidas">
			{#each r.cells as c (c.monday)}<i class="l-{c.level}" class:now={c.now}></i>{/each}
		</div>
		<span class="count">{r.of ? `${r.done} de ${r.of}` : ''}</span>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: minmax(64px, max-content) minmax(0, 1fr) 60px;
		gap: 9px 16px;
		align-items: center;
		font-size: 13px;
	}
	.weeks,
	.months {
		display: grid;
		grid-template-columns: repeat(var(--weeks), minmax(0, 1fr));
		gap: 3px;
	}
	.months {
		grid-column: 2;
		font-size: 11px;
		color: var(--hero-muted);
	}
	.months span {
		grid-row: 1;
		white-space: nowrap;
	}
	.months + .name {
		grid-column: 1;
	}
	.name {
		font-weight: 500;
		max-width: 110px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.count {
		text-align: right;
		color: var(--hero-muted);
		font-variant-numeric: tabular-nums;
	}
	i {
		height: 20px;
		border-radius: 4px;
		background: #34353c;
	}
	.l-future,
	.l-before {
		opacity: 0.5;
	}
	.l-rest {
		background: none;
		box-shadow: inset 0 0 0 1.5px #4a4b52;
	}
	.l-1 {
		background: #56575f;
	}
	.l-2 {
		background: #9a9993;
	}
	.l-3 {
		background: var(--accent);
	}
	.now {
		opacity: 1;
		box-shadow: 0 0 0 1.5px var(--hero-ink);
	}
	@media (max-width: 899px) {
		.grid {
			grid-auto-flow: dense;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 6px 12px;
		}
		.weeks,
		.months {
			grid-column: 1 / -1;
			gap: 1.5px;
		}
		.weeks {
			margin-bottom: 9px;
		}
		.name {
			max-width: none;
		}
		i {
			height: 18px;
			border-radius: 2px;
		}
	}
</style>
