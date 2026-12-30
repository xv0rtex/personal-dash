<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import HomeGrid from '#lib/components/HomeGrid.svelte';
	import WidgetNote from '#lib/components/WidgetNote.svelte';
	import HomelabCard from '#lib/components/today/HomelabCard.svelte';
	import ServersCard from '#lib/components/today/ServersCard.svelte';
	import TodosCard from '#lib/components/today/TodosCard.svelte';
	import ServicesCard from '#lib/components/ServicesCard.svelte';
	import PrinterCard from '#lib/components/PrinterCard.svelte';

	let { data } = $props();
</script>

<svelte:head><title>Casa · dash.</title></svelte:head>

<h1 class="serif">Casa</h1>

<div class="grid">
	{#if data.features.casa}
	<section class="card wide">
		<div class="card-head"><h2 class="card-title">Home Assistant</h2></div>
		{#if data.home.status === 'off'}
			<WidgetNote status="off" text={data.home.hint} />
		{:else if data.home.status === 'error'}
			<WidgetNote status="error" text={data.home.message} />
		{:else if data.home.data.length === 0}
			<WidgetNote status="off" text="Elige qué entidades ver con HA_ENTITIES en el .env (separadas por comas)." />
		{:else}
			<HomeGrid entities={data.home.data} cols={3} />
		{/if}
	</section>
	{/if}
	{#if data.features.recordatorios}
	<div class="full" id="recordatorios">
		<TodosCard todos={data.todos} today={data.today} full />
	</div>
	{/if}
	{#if data.features.homelab}
	<div class="full">
		<HomelabCard lab={data.lab} full />
	</div>
	{#if data.servers?.length}
		<div class="full">
			<ServersCard servers={data.servers} full />
		</div>
	{/if}
	<div class="full">
		<ServicesCard services={data.services} canTelegram={data.canTelegram} canCall={data.canCall} />
	</div>
	{/if}
	{#if data.printer.available}
		<div class="full" id="impresora">
			<PrinterCard status={data.printer} lists={data.todos.status === 'ok' ? data.todos.data.map((l) => ({ id: l.entityId, name: l.name })) : []} />
		</div>
	{/if}
</div>

<style>
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.wide {
		grid-column: 1 / -1;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 20px;
		align-items: start;
	}
	.full {
		grid-column: 1 / -1;
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.grid {
			grid-template-columns: minmax(0, 1fr);
		}
		.wide :global(.grid) {
			--cols: 2 !important;
		}
	}
</style>
