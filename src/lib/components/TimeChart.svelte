<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Una serie en el tiempo: línea (con su banda de mínima a máxima) o barras. Un solo eje.
	type P = { t: number; v: number; lo?: number; hi?: number };
	let {
		points,
		kind = 'line',
		label,
		format,
		when,
		tick,
		mark,
		zero = false,
		step,
		H = 220
	}: {
		points: P[];
		kind?: 'line' | 'bar';
		label: string;
		format: (n: number) => string;
		/** Fecha larga (al pasar por encima) y corta (eje) */
		when: (t: number) => string;
		tick: (t: number) => string;
		/** Línea de umbral, con su texto */
		mark?: { v: number; text: string };
		zero?: boolean;
		/** Separación normal entre puntos (ms): si falta más de tres veces eso, la línea se corta */
		step: number;
		H?: number;
	} = $props();

	let w = $state(0);
	let hover = $state<number | null>(null);
	// Las barras llegan hasta el borde: las cifras del eje van en su propio hueco
	const PAD = $derived({ l: kind === 'bar' ? 56 : 2, r: 2, t: 18, b: 22 });

	const nice = (span: number) => {
		const raw = span / 3;
		const p = 10 ** Math.floor(Math.log10(raw));
		return ([1, 2, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
	};
	const c = $derived.by(() => {
		const lo = Math.min(...points.map((p) => p.lo ?? p.v), ...(mark ? [mark.v] : []));
		const hi = Math.max(...points.map((p) => p.hi ?? p.v), ...(mark ? [mark.v] : []));
		const st = nice(Math.max(hi - (zero ? 0 : lo), 1e-9) || 1);
		const y0 = zero ? 0 : Math.floor(lo / st) * st - (lo === hi ? st : 0);
		const y1 = Math.ceil((hi + (hi === y0 ? st : 0)) / st) * st;
		const t0 = points[0].t;
		const t1 = points.at(-1)!.t;
		const iw = Math.max(1, w - PAD.l - PAD.r);
		const slot = iw / points.length;
		const x = (i: number) => (kind === 'bar' ? PAD.l + slot * (i + 0.5) : t1 === t0 ? PAD.l + iw / 2 : PAD.l + ((points[i].t - t0) / (t1 - t0)) * iw);
		const y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0)) * (H - PAD.t - PAD.b);
		const runs: number[][] = [];
		points.forEach((p, i) => (i && p.t - points[i - 1].t <= step * 3 ? runs.at(-1)!.push(i) : runs.push([i])));
		const grid: number[] = [];
		for (let v = y0; v <= y1 + st / 1000; v += st) grid.push(v);
		return {
			x, y, y0, grid,
			bar: Math.max(1, Math.min(24, slot - 2)),
			line: runs.map((r) => r.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(points[i].v).toFixed(1)}`).join('')).join(''),
			band: runs.filter((r) => r.length > 1).map((r) => r.map((i, k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)},${y(points[i].hi ?? points[i].v).toFixed(1)}`).join('') + [...r].reverse().map((i) => `L${x(i).toFixed(1)},${y(points[i].lo ?? points[i].v).toFixed(1)}`).join('') + 'Z').join(''),
			lone: runs.filter((r) => r.length === 1).map((r) => r[0]),
			ticks: [...new Set(points.length < 3 ? points.map((_, i) => i) : w < 480 ? [0, points.length >> 1, points.length - 1] : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (points.length - 1))))]
		};
	});
	const h = $derived(hover !== null && hover < points.length ? hover : null);

	/** En las barras la fecha va centrada debajo; la última solo se aparta si no cabe */
	const tickX = (i: number) => (kind === 'bar' ? Math.min(c.x(i), w - 2 - tick(points[i].t).length * 3.4) : c.x(i));

	function move(e: PointerEvent) {
		const px = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left;
		let best = 0;
		for (let i = 1; i < points.length; i++) if (Math.abs(c.x(i) - px) < Math.abs(c.x(best) - px)) best = i;
		hover = best;
	}
	function key(e: KeyboardEvent) {
		if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		hover = Math.max(0, Math.min(points.length - 1, (hover ?? points.length) + (e.key === 'ArrowRight' ? 1 : -1)));
	}
	/** Barra con la punta redondeada y la base recta */
	function bar(i: number): string {
		const x = c.x(i) - c.bar / 2;
		const top = c.y(points[i].v);
		const base = c.y(0);
		const r = Math.min(4, c.bar / 2, base - top);
		return `M${x},${base}V${top + r}Q${x},${top} ${x + r},${top}H${x + c.bar - r}Q${x + c.bar},${top} ${x + c.bar},${top + r}V${base}Z`;
	}
</script>

<div class="chart" bind:clientWidth={w} style="height: {H}px">
	{#if w}
		<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
		<svg data-i18n width={w} height={H} role="img" aria-label={label} tabindex="0" onpointermove={move} onpointerdown={move} onpointerleave={() => (hover = null)} onkeydown={key} onblur={() => (hover = null)}>
			{#each c.grid as v, i}
				<line class={i ? 'grid' : 'base'} x1={PAD.l} x2={w - PAD.r} y1={c.y(v)} y2={c.y(v)} />
				{#if i}<text class="axis" x="2" y={c.y(v) + (kind === 'bar' ? 4 : -4)}>{format(v)}</text>{/if}
			{/each}
			{#each c.ticks as i, k}
				<text class="axis" x={tickX(i)} y={H - 5} text-anchor={kind === 'bar' || points.length === 1 ? 'middle' : k === 0 ? 'start' : k === c.ticks.length - 1 ? 'end' : 'middle'}>{tick(points[i].t)}</text>
			{/each}
			{#if mark}
				<line class="mark" x1={PAD.l} x2={w - PAD.r} y1={c.y(mark.v)} y2={c.y(mark.v)} />
				<text class="axis marked" x={w - PAD.r} y={c.y(mark.v) - 5} text-anchor="end">{mark.text}</text>
			{/if}
			{#if kind === 'bar'}
				{#each points as p, i (p.t)}{#if p.v > 0}<path class="bar" class:dim={h !== null && h !== i} d={bar(i)} />{/if}{/each}
			{:else}
				<path class="band" d={c.band} />
				<path class="line" d={c.line} />
				{#each c.lone as i}<circle class="dot" cx={c.x(i)} cy={c.y(points[i].v)} r="4" />{/each}
				{#if h !== null}
					<line class="cross" x1={c.x(h)} x2={c.x(h)} y1={PAD.t} y2={H - PAD.b} />
					<circle class="dot" cx={c.x(h)} cy={c.y(points[h].v)} r="4" />
				{/if}
			{/if}
		</svg>
		{#if h !== null}
			{@const p = points[h]}
			<div class="tip" class:left={c.x(h) > w / 2} style="left: {c.x(h)}px">
				<strong>{format(p.v)}</strong>
				{#if p.lo !== undefined && p.hi !== undefined && p.hi > p.lo}<span>{format(p.lo)} – {format(p.hi)}</span>{/if}
				<span class="t">{when(p.t)}</span>
			</div>
		{/if}
	{/if}
</div>

<style>
	.chart {
		position: relative;
		width: 100%;
	}
	svg {
		display: block;
		touch-action: pan-y;
		border-radius: 8px;
	}
	.grid {
		stroke: var(--line-soft);
	}
	.base {
		stroke: var(--line);
	}
	.axis {
		fill: var(--muted);
		font-size: 11px;
		font-family: var(--font-mono);
		paint-order: stroke;
		stroke: var(--card);
		stroke-width: 3px;
	}
	.mark {
		stroke: var(--danger);
	}
	.line {
		fill: none;
		stroke: var(--ink);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.band {
		fill: var(--ink);
		opacity: 0.1;
	}
	.bar {
		fill: var(--ink);
	}
	.bar.dim {
		opacity: 0.45;
	}
	.dot {
		fill: var(--ink);
		stroke: var(--card);
		stroke-width: 2;
	}
	.cross {
		stroke: var(--dash);
	}
	.tip {
		position: absolute;
		top: 0;
		transform: translateX(12px);
		background: var(--pop-bg);
		color: var(--pop-text);
		border-radius: var(--radius-sm);
		padding: 8px 10px;
		font-size: 12px;
		display: grid;
		gap: 3px;
		pointer-events: none;
		white-space: nowrap;
		box-shadow: var(--shadow-pop);
		font-variant-numeric: tabular-nums;
	}
	.tip.left {
		transform: translateX(calc(-100% - 12px));
	}
	.tip .t {
		opacity: 0.7;
	}
</style>
