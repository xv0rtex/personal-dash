<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TarsCard from '#lib/components/today/TarsCard.svelte';
	import PushInvite from '#lib/components/today/PushInvite.svelte';
	import SummaryCard from '#lib/components/today/SummaryCard.svelte';
	import CommuteCard from '#lib/components/today/CommuteCard.svelte';
	import WeatherCard from '#lib/components/today/WeatherCard.svelte';
	import AgendaCard from '#lib/components/today/AgendaCard.svelte';
	import TodosCard from '#lib/components/today/TodosCard.svelte';
	import FocusCard from '#lib/components/today/FocusCard.svelte';
	import FocusNow from '#lib/components/today/FocusNow.svelte';
	import FrenoCard from '#lib/components/today/FrenoCard.svelte';
	import TrainCard from '#lib/components/today/TrainCard.svelte';
	import HabitsCard from '#lib/components/today/HabitsCard.svelte';
	import NewsCard from '#lib/components/today/NewsCard.svelte';
	import HomelabCard from '#lib/components/today/HomelabCard.svelte';
	import ServersCard from '#lib/components/today/ServersCard.svelte';
	import HomeCard from '#lib/components/today/HomeCard.svelte';
	import GastosCard from '#lib/components/today/GastosCard.svelte';
	import Countdowns from '#lib/components/today/Countdowns.svelte';

	let { data } = $props();
	const d = $derived(data.dash);

	const chips = $derived.by(() => {
		const out: string[] = [];
		if (d.agenda.status === 'ok') {
			const n = d.agenda.data.filter((e) => e.start.slice(0, 10) === d.today).length;
			out.push(n === 0 ? 'Agenda libre' : `${n} ${n === 1 ? 'evento' : 'eventos'}`);
		}
		if (d.todos.status === 'ok') {
			const due = d.todos.data
				.flatMap((l) => l.items)
				.filter((i) => i.status === 'needs_action' && i.due && i.due.slice(0, 10) <= d.today).length;
			if (due) out.push(`${due} ${due === 1 ? 'recordatorio' : 'recordatorios'} para hoy`);
		}
		if (d.mail?.important) out.push(`${d.mail.important} ${d.mail.important === 1 ? 'correo importante' : 'correos importantes'}`);
		else if (d.mail?.unread) out.push(`${d.mail.unread} ${d.mail.unread === 1 ? 'correo sin leer' : 'correos sin leer'}`);
		const pend = d.habits.filter((h) => h.scheduledToday && !h.doneToday).length;
		if (pend) out.push(`${pend} ${pend === 1 ? 'hábito pendiente' : 'hábitos pendientes'}`);
		if (d.homelab.status === 'ok' && d.homelab.data.guests.down.length) {
			const n = d.homelab.data.guests.down.length;
			out.push(`${n} ${n === 1 ? 'servicio caído' : 'servicios caídos'}`);
		}
		return out;
	});

	// Lo que está encendido en Ajustes › Funciones decide qué tarjetas hay y cómo se reparten
	const f = $derived(data.features);
	// Sin traslados a la vista, su sitio al lado del resumen es para la agenda
	const travel = $derived(f.traslados && (d.trip.status !== 'ok' || !!d.trip.data));
	const mid = $derived(['s12', 's12', 's6', 's4'][Number(travel) + Number(f.recordatorios) + Number(f.habitos)]);
	const showGastos = $derived(f.gastos && d.gastos.status !== 'off');
	const left = $derived(f.noticias || f.casa);
	const right = $derived(showGastos || f.homelab);
</script>

<svelte:head><title>Hoy · dash.</title></svelte:head>

<div class="g">
	{#if d.focus?.active}<div class="s12 o-focus"><FocusNow focus={d.focus} /></div>{/if}
	<div class="s8 o-hero">
		<SummaryCard summary={data.summary} enabled={data.flags.claude} {chips} />
	</div>
	<div class="s4 o-side side">
		{#if travel}<CommuteCard trip={d.trip} travelToday={d.travelToday} />{:else}<AgendaCard agenda={d.agenda} today={d.today} max={2} />{/if}
		<WeatherCard weather={d.weather} />
		{#if d.focus && !d.focus.active}<div class="freno"><FocusCard focus={d.focus} /></div>{/if}
		{#if d.freno.length}<div class="freno"><FrenoCard stats={d.freno} /></div>{/if}
	</div>

	{#if data.nudge}<div class="s12 o-tars"><TarsCard nudge={data.nudge} /></div>{/if}
	{#if data.push?.publicKey}<PushInvite publicKey={data.push.publicKey} />{/if}

	{#if travel}<div class="{mid} o-agenda"><AgendaCard agenda={d.agenda} today={d.today} /></div>{/if}
	{#if f.recordatorios}<div class="{mid} o-todos"><TodosCard todos={d.todos} today={d.today} /></div>{/if}
	{#if f.habitos}<div class="{mid} o-habits"><HabitsCard habits={d.habits} heatmap={d.heatmap} /></div>{/if}

	{#if d.train}<div class="s12 o-run"><TrainCard train={d.train} /></div>{/if}

	<!-- Noticias rellena lo que deje Casa hasta la altura de Gastos + Homelab (sin huecos ni scroll de más) -->
	{#if left}
		<div class="{right ? 's8' : 's12'} o-news lstack">
			{#if f.noticias}<NewsCard news={d.news} ai={data.flags.claude} fill />{/if}
			{#if f.casa}<HomeCard home={d.home} wide />{/if}
		</div>
	{/if}
	{#if right}
		<div class="{left ? 's4' : 's12'} o-lab stack">
			{#if showGastos}<GastosCard gastos={d.gastos} />{/if}
			{#if f.homelab}<HomelabCard lab={d.homelab} />{/if}
			{#if f.homelab && d.servers?.length}<ServersCard servers={d.servers} />{/if}
		</div>
	{/if}

	{#if f.cuentas || d.gifts}<div class="s12 o-count"><Countdowns items={f.cuentas ? d.countdowns : []} gift={d.gifts} manage={!!f.cuentas} /></div>{/if}
</div>

<style>
	.g {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: 20px;
		align-items: stretch;
	}
	.g > div {
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.g > div > :global(section) {
		flex: 1;
	}
	.s4 {
		grid-column: span 4;
	}
	.s6 {
		grid-column: span 6;
	}
	.s8 {
		grid-column: span 8;
	}
	.s12 {
		grid-column: span 12;
	}
	.side,
	.stack,
	.lstack {
		gap: 20px;
	}
	.lstack > :global(section:last-child) {
		flex: 0 0 auto !important;
	}
	.side > :global(section),
	.stack > :global(section) {
		flex: 0 0 auto !important;
	}
	.side > :global(section:first-child) {
		flex: 1 !important;
	}
	@media (max-width: 1100px) {
		.s4 {
			grid-column: span 6;
		}
		.s8 {
			grid-column: span 12;
		}
		.o-side {
			grid-column: span 12;
			display: grid !important;
			grid-template-columns: 1fr 1fr;
		}
		.side > .freno {
			grid-column: 1 / -1;
		}
		.o-lab {
			grid-column: span 12;
			display: grid !important;
			grid-template-columns: 1fr 1fr;
		}
		.o-habits {
			grid-column: span 12;
		}
		.o-habits.s6 {
			grid-column: span 6;
		}
		.s12.o-lab {
			grid-template-columns: 1fr 1fr;
		}
	}

	@media (min-width: 900px) and (max-width: 1100px) {
		/* Con la agenda: a la izquierda, y el tiempo e Instagram apilados a la derecha */
		.side:has(> :global(.agenda)) {
			grid-template-rows: 1fr auto;
		}
		.side > :global(.agenda) {
			grid-row: 1 / 3;
		}
		.side:has(> :global(.agenda)) > .freno {
			grid-column: 2;
		}
	}

	@media (max-width: 899px) {
		.g {
			gap: 14px;
		}
		.g > div {
			grid-column: span 12 !important;
		}
		.side,
		.stack,
		.lstack {
			gap: 14px;
		}
		.o-side {
			grid-template-columns: minmax(0, 1fr);
		}
		.o-lab {
			grid-template-columns: 1fr;
		}
		/* Orden pensado para el móvil */
		.o-focus {
			order: 0;
		}
		.o-hero {
			order: 1;
		}
		.o-tars {
			order: 1;
		}
		.o-side {
			order: 2;
		}
		.o-habits,
		.o-run {
			order: 3;
		}
		.o-agenda {
			order: 2;
		}
		.o-todos {
			order: 5;
		}
		.o-news {
			order: 6;
		}
		.o-count {
			order: 7;
		}
		.o-lab {
			order: 8;
		}
		.g :global(.card) {
			padding: 20px;
			border-radius: 26px;
		}
	}
</style>
