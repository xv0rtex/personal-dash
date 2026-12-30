<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { Trip } from '#lib/server/trips.ts';
	import type { Widget } from '#lib/server/cache.ts';
	import { addDays, DAY_NAMES, formatDuration, hhmmToMinutes, localParts, weekdayOf } from '#lib/time.ts';

	let { trip, travelToday }: { trip: Widget<Trip>; travelToday: boolean } = $props();

	const MODE = { transit: 'en transporte', drive: 'en coche', moto: 'en moto', walk: 'andando' } as const;
	const ICON = { transit: 'train', drive: 'car', moto: 'moto', walk: 'walk' } as const;

	const view = $derived.by(() => {
		if (trip.status !== 'ok' || !trip.data) return null;
		const t = trip.data;
		const now = localParts();
		const nowMin = now.hour * 60 + now.minute;
		// En el día de hoy, la siguiente salida pendiente; si no, la primera del día
		const next = t.isToday
			? (t.legs.find((l) => hhmmToMinutes(l.leave) >= nowMin - 5) ?? t.legs.find((l) => hhmmToMinutes(l.arrive_time) > nowMin) ?? t.legs[0])
			: t.legs[0];
		// Si la hora fija es la de salida, debajo se dice a qué hora llegas
		const tomorrow = addDays(now.date, 1);
		const dayLabel = t.isToday ? 'Hoy' : t.date === tomorrow ? `Mañana, ${DAY_NAMES[weekdayOf(t.date)].toLowerCase()}` : DAY_NAMES[weekdayOf(t.date)];
		const minsLeft = t.isToday ? hhmmToMinutes(next.leave) - nowMin : null;
		return { t, next, dayLabel, minsLeft };
	});
</script>

<section class="card-accent commute" aria-label="Trayecto">
	<div class="head">
		<span class="strong">{travelToday ? 'Hoy toca moverse' : 'Hoy · sin desplazamientos'}</span>
		<a href="/ajustes/traslados">Traslados</a>
	</div>

	{#if trip.status === 'off'}
		<p class="free serif">Conecta tus traslados</p>
		<a class="setup" href="/ajustes/traslados">{trip.hint}</a>
	{:else if trip.status === 'error'}
		<WidgetNote status="error" text={trip.message} />
	{:else if view}
		<div class="when">
			<span class="small">{view.dayLabel} · {MODE[view.next.mode]}</span>
			<div class="leave">
				<span>Sal a las</span>
				<strong class="mono">{view.next.leave}</strong>
			</div>
			{#if view.next.anchor === 'leave'}<span class="small eta">llegas sobre las <span class="mono">{view.next.arrive_time}</span></span>{/if}
			{#if view.minsLeft !== null && view.minsLeft >= 0 && view.minsLeft <= 120}
				<span class="soon">{view.minsLeft === 0 ? '¡Ya!' : `en ${formatDuration(view.minsLeft)}`}</span>
			{/if}
		</div>
		<ul class="legs">
			{#each view.t.legs as l (l.id)}
				<li class:active={l.id === view.next.id}>
					<span class="arr mono" title={l.anchor === 'leave' ? `Sales a las ${l.leave}; llegas sobre las ${l.arrive_time}` : `Llegas a las ${l.arrive_time}`}>{#if l.anchor === 'leave'}<span class="out">sal</span>{l.leave}{:else}{l.arrive_time}{/if}</span>
					<Icon name={ICON[l.mode]} size={15} />
					<span class="route" title="{l.from_label} → {l.to_label}"><strong translate="no">{l.title}</strong> · {l.from_label} → {l.to_label}</span>
					<a
						class="dur"
						href={l.mapsUrl}
						target="_blank"
						rel="noopener noreferrer"
						title={(l.source === 'fixed' ? 'Antelación fijada por ti' : l.source === 'traffic' ? 'Con el tráfico previsto a esa hora' : l.source === 'google' ? 'Según Google Maps' : 'Estimación (sin Google)') + ' · ver ruta'}
					>
						{#if l.live}<span class="live"></span>{/if}{formatDuration(l.minutes)}
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.commute {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.eta {
		opacity: 0.8;
	}
	.out {
		font-family: var(--font-sans);
		font-size: 10px;
		opacity: 0.7;
		margin-right: 3px;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		font-size: 13px;
	}
	.strong {
		font-weight: 600;
	}
	.head a {
		color: inherit;
	}
	.when {
		display: flex;
		flex-direction: column;
		gap: 2px;
		position: relative;
	}
	.leave {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}
	.leave span {
		font-size: 15px;
	}
	.leave strong {
		font-size: 52px;
		font-weight: 500;
		letter-spacing: -0.04em;
		line-height: 1;
	}
	.soon {
		position: absolute;
		right: 0;
		bottom: 6px;
		background: var(--on-accent);
		color: var(--accent);
		border-radius: 999px;
		padding: 4px 10px;
		font-size: 12px;
		font-weight: 600;
	}
	.legs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
		font-size: 13px;
	}
	.legs li {
		display: flex;
		align-items: center;
		gap: 8px;
		opacity: 0.75;
	}
	.legs li.active {
		opacity: 1;
	}
	.arr {
		background: var(--on-accent);
		color: #fff;
		border-radius: 8px;
		padding: 4px 8px;
		font-weight: 600;
	}
	.route {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.dur {
		font-weight: 600;
		color: inherit;
		text-decoration: none;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
	}
	.dur:hover {
		text-decoration: underline;
	}
	.live {
		width: 7px;
		height: 7px;
		border-radius: 9px;
		background: var(--on-accent);
		animation: pulse 2s infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.3;
		}
	}
	.setup {
		color: inherit;
		font-size: 13px;
	}
	.free {
		margin: 0;
		font-size: 30px;
		line-height: 1.1;
	}
	@media (max-width: 899px) {
		.commute {
			padding: 18px;
			border-radius: 26px;
		}
		.leave strong {
			font-size: 40px;
		}
		.leave span {
			font-size: 13px;
		}
		.head a {
			display: none;
		}
	}
</style>
