<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Una línea por app: cuántas veces la has abierto hoy, tu media de la última semana y las dos últimas semanas en barras
	import type { FrenoStats } from '#lib/server/freno.ts';

	let { stats }: { stats: FrenoStats[] } = $props();
	const one = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
</script>

<section class="freno" aria-label="Freno al scroll">
	{#each stats as s (s.app)}
		{@const top = Math.max(1, ...s.days.map((d) => d.n))}
		<a href="/ajustes/freno">
			<span class="name" translate="no">{s.name}</span>
			<span class="txt">
				<b>{s.today.n}</b> <span class="muted">{s.today.n === 1 ? 'vez hoy' : 'veces hoy'}</span>{#if s.week !== null}<span class="muted">{' · '}media {one.format(s.week)}</span>{/if}
			</span>
			<span class="bars" aria-hidden="true">
				{#each s.days.slice(1) as d, i (d.date)}<i class:now={i === 13} style="height: {d.n ? Math.max(15, (d.n / top) * 100) : 10}%"></i>{/each}
			</span>
		</a>
	{/each}
</section>

<style>
	.freno {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 18px;
		padding: 0 18px;
	}
	a {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 44px;
		color: var(--ink);
		text-decoration: none;
		font-size: 13px;
		white-space: nowrap;
	}
	a + a {
		border-top: 1px solid var(--line-soft);
	}
	.name {
		font-weight: 600;
	}
	.txt {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.bars {
		display: flex;
		align-items: flex-end;
		gap: 2px;
		height: 18px;
		flex: none;
	}
	.bars i {
		width: 4px;
		border-radius: 2px;
		background: var(--heat-1, var(--line));
	}
	.bars i.now {
		background: var(--ink);
	}
	/* En pantallas muy estrechas, menos barras: así cabe el texto entero */
	@media (max-width: 374px) {
		.bars i:nth-child(-n + 4) {
			display: none;
		}
	}
</style>
