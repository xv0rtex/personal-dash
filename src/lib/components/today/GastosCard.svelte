<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { Widget } from '#lib/server/cache.ts';
	import type { MonthCard } from '#lib/server/integrations/gastos.ts';
	import { money } from '#lib/fmt.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { gastos }: { gastos: Widget<MonthCard> } = $props();
	const d = $derived(gastos.status === 'ok' ? gastos.data : null);
	const eur = (n: number, compact = false) => (ui.hideMoney ? '•••• €' : money(n, d?.moneda ?? 'EUR', compact));
	const diff = $derived(d && d.hastaHoyAnterior ? Math.round(((d.gastos - d.hastaHoyAnterior) / d.hastaHoyAnterior) * 100) : null);
</script>

<section class="card gastos" aria-label="Gastos">
	<div class="card-head">
		<h2 class="card-title"><a href="/gastos">Gastos</a></h2>
		<div class="head-r">
			{#if d?.vista}<span class="badge vista" title="Como en Gastos: sin la cuenta que dejas fuera">{d.vista}</span>{/if}
			{#if d?.alertas.some((a) => a.excedido)}
				<span class="badge badge-danger">Presupuesto pasado</span>
			{/if}
			{#if d}
				<button class="eye" onclick={() => ui.toggleMoney()} aria-pressed={ui.hideMoney} aria-label={ui.hideMoney ? 'Enseñar las cantidades' : 'Ocultar las cantidades'}>
					<Icon name={ui.hideMoney ? 'eye-off' : 'eye'} size={16} />
				</button>
			{/if}
		</div>
	</div>

	{#if gastos.status === 'off'}
		<WidgetNote status="off" text={gastos.hint} />
	{:else if gastos.status === 'error'}
		<WidgetNote status="error" text={gastos.message} />
	{:else if d}
		<div class="sum">
			<span class="serif big">{eur(d.gastos)}</span>
			<span class="lbl">
				{#if diff !== null}
					este mes ·&nbsp;<span class:up={diff > 0} class:down={diff < 0}>{diff > 0 ? '+' : ''}{diff}%</span>&nbsp;que a estas alturas del anterior
				{:else}
					este mes
				{/if}
			</span>
		</div>

		{#if d.top.length}
			<ul class="cats">
				{#each d.top as c}
					<li>
						<span class="n" translate="no">{c.nombre}</span>
						<span class="bar"><span style="width: {(c.total / d.top[0].total) * 100}%"></span></span>
						<span class="mono v">{eur(c.total, true)}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="muted small">Nada gastado todavía este mes.</p>
		{/if}

		{#each d.alertas.slice(0, 2) as a}
			<div class="alert" class:over={a.excedido}>
				<Icon name="warning" size={14} />
				<span>
					<strong>{a.etiqueta}</strong>
					{a.excedido ? `: te has pasado ${eur(-a.restante, true)}` : `: llevas el ${a.pct}% (quedan ${eur(a.restante, true)})`}
				</span>
			</div>
		{/each}
	{/if}
</section>

<style>
	.vista {
		background: var(--chip);
		color: var(--muted);
	}
	.head-r {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.eye {
		border: 0;
		background: none;
		color: var(--muted);
		padding: 4px;
		border-radius: 8px;
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.eye:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.card-title a {
		color: inherit;
		text-decoration: none;
	}
	.sum {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 14px;
	}
	.big {
		font-size: 38px;
		line-height: 1;
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}
	.up {
		color: var(--danger-ink);
		font-weight: 600;
	}
	.down {
		color: var(--ok);
		font-weight: 600;
	}
	.cats {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.cats li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 80px auto;
		gap: 10px;
		align-items: center;
		font-size: 13px;
	}
	.n {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.bar {
		height: 6px;
		border-radius: 99px;
		background: var(--chip);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.v {
		min-width: 58px;
		text-align: right;
	}
	.alert {
		display: flex;
		gap: 8px;
		align-items: flex-start;
		margin-top: 12px;
		font-size: 13px;
		color: var(--muted);
	}
	.alert.over {
		color: var(--danger-ink);
	}
	.alert :global(svg) {
		flex: none;
		margin-top: 2px;
	}
</style>
