<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { shortDate } from '#lib/time.ts';
	import type { HeatCell } from '#lib/server/habits.ts';

	let {
		cells,
		max = 22,
		gap = 4,
		labels = true,
		describe,
		onpick,
		fit = false,
		shown = $bindable(0)
	}: {
		cells: HeatCell[];
		/** Tamaño máximo de cada casilla en px: el heatmap ocupa el ancho disponible hasta ahí */
		max?: number;
		gap?: number;
		labels?: boolean;
		describe?: (c: HeatCell) => string;
		onpick?: (date: string) => void;
		/** Enseña tantas semanas (las más recientes) como quepan a lo ancho, con casillas de ~max px */
		fit?: boolean;
		/** Cuántas semanas se están enseñando (para el título) */
		shown?: number;
	} = $props();

	let width = $state(0);

	const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
	const DAYS = ['L', '', 'X', '', 'V', '', ''];

	// Columnas = semanas (los datos ya vienen alineados de lunes a domingo)
	const allWeeks = $derived(Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7)));
	// Sin medir aún (servidor): 12 semanas, como siempre
	const fitN = $derived(
		!fit ? allWeeks.length : width ? Math.max(12, Math.floor((width - (labels ? 14 : 0) + (labels ? 0 : gap)) / (max + gap))) : 12
	);
	const weeks = $derived(allWeeks.slice(-Math.min(fitN, allWeeks.length)));
	$effect(() => {
		shown = weeks.length;
	});
	const months = $derived(
		weeks.map((w, i) => {
			const m = Number(w[0].date.slice(5, 7)) - 1;
			const prev = i > 0 ? Number(weeks[i - 1][0].date.slice(5, 7)) - 1 : -1;
			// Etiqueta en la primera semana de cada mes (y en la primera si hay sitio)
			return m !== prev && (i > 0 || Number(w[0].date.slice(8)) <= 21) ? MONTHS[m] : '';
		})
	);
	const today = $derived([...cells].reverse().find((c) => !c.future)?.date);

	const label = (c: HeatCell) =>
		`${shortDate(c.date)}${c.future ? '' : c.off ? ' · no tocaba' : describe ? ` · ${describe(c)}` : ''}`;
</script>

<div class="heat" class:labels class:fit bind:clientWidth={width} style="--n: {weeks.length}; --max: {max}px; --gap: {gap}px" role="group" aria-label="Historial">
	{#if labels}
		<span class="corner"></span>
		{#each months as m}<span class="mon" data-month>{m}</span>{/each}
	{/if}
	{#each DAYS as d, row}
		{#if labels}<span class="day">{d}</span>{/if}
		{#each weeks as w, wi}
			{@const c = w[row]}
			{@const edge = wi < 2 ? 'tip-start' : wi >= weeks.length - 2 ? 'tip-end' : ''}
			{#if !c}
				<span class="cell void"></span>
			{:else if onpick && !c.future}
				<button
					class="cell l{c.level} {edge}"
					class:off={c.off && !c.level}
					class:today={c.date === today}
					data-tip={label(c)}
					aria-label={label(c)}
					onclick={() => onpick(c.date)}
				></button>
			{:else}
				<span
					class="cell l{c.level} {edge}"
					class:off={c.off && !c.level}
					class:future={c.future}
					class:today={c.date === today}
					data-tip={c.future ? null : label(c)}
				></span>
			{/if}
		{/each}
	{/each}
</div>

<style>
	.heat {
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, var(--max)));
		gap: var(--gap);
		width: 100%;
		max-width: calc(var(--n) * var(--max) + (var(--n) - 1) * var(--gap));
	}
	.heat.labels {
		grid-template-columns: 14px repeat(var(--n), minmax(0, var(--max)));
		max-width: calc(14px + var(--n) * (var(--max) + var(--gap)));
	}
	/* fit: las semanas que caben, repartidas a todo el ancho */
	.heat.fit {
		grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		max-width: none;
	}
	.heat.fit.labels {
		grid-template-columns: 14px repeat(var(--n), minmax(0, 1fr));
	}
	.corner,
	.mon,
	.day {
		font-size: 10px;
		line-height: 1;
		color: var(--heat-label, var(--muted-2));
		user-select: none;
	}
	.mon {
		white-space: nowrap;
		overflow: visible;
		padding-bottom: 2px;
	}
	.day {
		display: flex;
		align-items: center;
	}
	.cell {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		border-radius: 22%;
		border: 0;
		padding: 0;
		background: var(--heat-0);
		transition: transform 0.12s;
	}
	.l1 {
		background: var(--heat-1);
	}
	.l2 {
		background: var(--heat-2);
	}
	.l3 {
		background: var(--heat-3);
	}
	.off {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--heat-0);
	}
	.future {
		background: transparent;
		box-shadow: inset 0 0 0 1px var(--heat-0);
		opacity: 0.5;
	}
	.void {
		background: transparent;
	}
	.today {
		box-shadow: 0 0 0 2px var(--heat-today, var(--ink));
	}
	button.cell {
		cursor: pointer;
	}
	button.cell:hover {
		transform: scale(1.15);
	}
	button.cell:focus-visible {
		outline: 2px solid var(--heat-today, var(--ink));
		outline-offset: 1px;
	}
</style>
