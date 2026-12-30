<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import type { Countdown } from '#lib/server/countdowns.ts';
	import { longDate } from '#lib/time.ts';
	import Icon from '#lib/components/Icon.svelte';

	let {
		items,
		gift = null,
		manage = true
	}: { items: Countdown[]; gift?: { label: string; days: number; pending: number } | null; manage?: boolean } = $props();
</script>

<section class="row" aria-label="Cuentas atrás">
	{#each items.slice(0, 4) as c (c.id)}
		<div class="cd" class:soon={c.days <= 7}>
			<div class="l">
				<span class="label" translate="no">{c.label}</span>
				<span class="tiny muted">{longDate(c.date)}</span>
			</div>
			<div class="r">
				<span class="serif n">{c.days === 0 ? 'Hoy' : c.days}</span>
				{#if c.days > 0}<span class="tiny muted">{c.days === 1 ? 'día' : 'días'}</span>{/if}
			</div>
		</div>
	{/each}
	{#if gift}
		<a class="cd add gift" href="/regalos">
			<span class="label"><Icon name="gift" size={15} />Regalos</span>
			<span class="tiny muted">
				{#if gift.days >= 0}{gift.label} {gift.days === 0 ? 'hoy' : gift.days === 1 ? 'mañana' : `en ${gift.days} días`}{gift.pending ? ` · ${gift.pending} ${gift.pending === 1 ? 'idea' : 'ideas'}` : ''}{:else}Ideas para quien quieras{/if}
			</span>
		</a>
	{/if}
	{#if manage}
		<a class="cd add" href="/ajustes/cuentas">
			<span class="label">{items.length ? 'Gestionar' : 'Añade una cuenta atrás'}</span>
			<span class="tiny muted">Exámenes, viajes, entregas…</span>
		</a>
	{/if}
</section>

<style>
	.row {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 20px;
	}
	.cd {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 24px;
		padding: 18px 22px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-width: 0;
	}
	.cd.soon {
		background: var(--pop-bg);
		color: var(--pop-text);
		border-color: var(--pop-bg);
	}
	.cd.soon .n {
		color: var(--pop-ink);
	}
	.cd.soon .muted {
		color: inherit;
		opacity: 0.7;
	}
	.l {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.label {
		font-size: 14px;
		font-weight: 600;
	}
	.r {
		display: flex;
		align-items: baseline;
		gap: 4px;
	}
	.n {
		font-size: 44px;
		line-height: 1;
	}
	.add {
		text-decoration: none;
		color: var(--ink);
		border-style: dashed;
		background: transparent;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 2px;
	}
	@media (max-width: 899px) {
		.row {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 14px;
		}
		.cd {
			flex-direction: column;
			align-items: flex-start;
			padding: 16px;
			border-radius: 22px;
		}
		.n {
			font-size: 38px;
		}
	}
	.gift .label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
</style>
