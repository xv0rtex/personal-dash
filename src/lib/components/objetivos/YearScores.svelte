<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// El año del diario: una fila por mes y una casilla por día, más clara cuanto mejor fue
	import { longDate } from '#lib/time.ts';

	let { year, today, entries, selected, onpick }: { year: number; today: string; entries: { date: string; score: number | null }[]; selected: string; onpick: (date: string) => void } = $props();
	const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
	const by = $derived(new Map(entries.map((e) => [e.date, e])));
	const rows = $derived(
		MONTHS.map((label, m) => ({
			label,
			days: Array.from({ length: new Date(Date.UTC(year, m + 1, 0)).getUTCDate() }, (_, d) => {
				const date = `${year}-${String(m + 1).padStart(2, '0')}-${String(d + 1).padStart(2, '0')}`;
				return { date, entry: by.get(date) };
			})
		}))
	);
	const level = (s: number) => (s <= 3 ? 1 : s <= 5 ? 2 : s <= 7 ? 3 : s <= 9 ? 4 : 5);
	const say = (date: string, e?: { score: number | null }) => `${longDate(date)}: ${!e ? 'sin escribir' : e.score === null ? 'escrito, sin nota' : `un ${e.score}`}`;
</script>

<div class="scores">
	{#each rows as r (r.label)}
		<span class="m">{r.label}</span>
		<div class="days">
			{#each r.days as d (d.date)}
				<button class={d.entry ? (d.entry.score === null ? 'w' : `s${level(d.entry.score)}`) : ''} class:sel={d.date === selected} disabled={d.date > today} onclick={() => onpick(d.date)} title={say(d.date, d.entry)} aria-label={say(d.date, d.entry)}>{d.entry?.score ?? ''}</button>
			{/each}
		</div>
	{/each}
</div>

<style>
	.scores {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: 4px 14px;
		align-items: center;
	}
	.m {
		font-size: 12px;
		color: var(--hero-muted);
	}
	.days {
		display: grid;
		grid-template-columns: repeat(31, minmax(0, 1fr));
		gap: 4px;
	}
	button {
		height: 24px;
		min-width: 0;
		padding: 0;
		border: 0;
		border-radius: 6px;
		background: #26272c;
		color: #15161a;
		font-size: 11px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	button:disabled {
		opacity: 0.45;
	}
	.w {
		background: none;
		box-shadow: inset 0 0 0 1.5px #77787f;
	}
	.s1 {
		background: #5a5b63;
		color: #f3f2ee;
	}
	.s2 {
		background: #8f8e88;
	}
	.s3 {
		background: color-mix(in oklab, var(--accent) 45%, #b5b4ad);
	}
	.s4 {
		background: var(--accent);
	}
	.s5 {
		background: color-mix(in oklab, var(--accent) 35%, #fff);
	}
	.sel {
		outline: 2px solid var(--hero-ink);
		outline-offset: 1px;
	}
	@media (max-width: 899px) {
		.scores {
			gap: 3px 8px;
		}
		.m {
			font-size: 11px;
		}
		.days {
			gap: 1.5px;
		}
		button {
			height: 19px;
			border-radius: 2px;
			font-size: 0;
		}
	}
</style>
