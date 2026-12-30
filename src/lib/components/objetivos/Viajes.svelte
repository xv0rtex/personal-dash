<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import DateField from '../DateField.svelte';
	import Icon from '../Icon.svelte';
	import WidgetNote from '../WidgetNote.svelte';
	import type { Widget } from '#lib/server/cache.ts';
	import { countryAt, fit, parsePath, project, summarize, upcoming, WORLD, yearOf, years, type Country, type Trip, type View } from '#lib/travel-rules.ts';
	import { api } from '#lib/api.ts';
	import { daysBetween, todayISO } from '#lib/time.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { viajes }: { viajes: Widget<Trip[]> } = $props();

	const today = todayISO();
	const all = $derived(viajes.status === 'ok' ? viajes.data : []);
	const yearList = $derived(years(all, today));
	/** null: todos los años */
	let year = $state<number | null>(Number(todayISO().slice(0, 4)));
	let picked = $state<string | null>(null);

	const thisYear = Number(today.slice(0, 4));
	const done = $derived(all.filter((t) => t.estado !== 'planeado' && (year === null || yearOf(t) === year)));
	// Los planes miran hacia delante: no pintan nada al repasar un año pasado
	const plans = $derived(year === null || year === thisYear ? upcoming(all) : []);
	const sum = $derived(summarize(all, year, today));

	// ---- Mapa: SVG propio, sin pedir nada fuera de casa ----
	let countries = $state.raw<(Country & { d: string })[]>([]);
	let w = $state(0);
	let h = $state(0);
	let moved = $state<View | null>(null);

	onMount(async () => {
		const m = (await import('#lib/world-map.json')).default as unknown as [string, string][];
		countries = m.map(([id, d]) => ({ id, d, rings: parsePath(d) }));
	});

	const pins = $derived(
		[...plans, ...done].flatMap((t) =>
			t.lugares.map((l, i) => {
				const [x, y] = project(l.lat, l.lng);
				return { key: `${t.id}-${i}`, trip: t, name: l.nombre, x, y, plan: t.estado === 'planeado' };
			})
		)
	);
	const focus = $derived(picked ? pins.filter((p) => p.trip.id === picked) : pins);
	const view = $derived(clamp(moved ?? fit((focus.length ? focus : pins).map((p): [number, number] => [p.x, p.y]), w || 600, h || 320)));
	const visited = $derived(new Set(countries.length ? pins.filter((p) => !p.plan).map((p) => countryAt(countries, p.x, p.y)).filter((c) => c !== null) : []));

	// Lo más lejos: el mundo llena el recuadro, sin franjas vacías
	const minK = $derived(Math.max((w || 600) / WORLD, (h || 320) / (8300 - 900)));
	function clamp(v: View): View {
		const k = Math.max(minK, Math.min(4, v.k));
		const half = [(w || 600) / 2 / k, (h || 320) / 2 / k];
		const lim = (n: number, r: number, lo: number, hi: number) => (hi - lo < r * 2 ? (lo + hi) / 2 : Math.max(lo + r, Math.min(hi - r, n)));
		return { k, x: lim(v.x, half[0], 0, WORLD), y: lim(v.y, half[1], 900, 8300) };
	}
	/** Acerca o aleja sin mover el punto (px, py) del recuadro */
	function zoom(f: number, px = w / 2, py = h / 2) {
		const v = view;
		const k = Math.max(minK, Math.min(4, v.k * f));
		const wx = v.x + (px - w / 2) / v.k;
		const wy = v.y + (py - h / 2) / v.k;
		moved = clamp({ k, x: wx - (px - w / 2) / k, y: wy - (py - h / 2) / k });
	}

	const fingers = new Map<number, [number, number]>();
	let box = $state<HTMLDivElement>();
	const at = (e: PointerEvent | WheelEvent | MouseEvent): [number, number] => {
		const r = box!.getBoundingClientRect();
		return [e.clientX - r.left, e.clientY - r.top];
	};
	function down(e: PointerEvent) {
		if ((e.target as Element).closest('button')) return;
		box!.setPointerCapture(e.pointerId);
		fingers.set(e.pointerId, at(e));
	}
	function move(e: PointerEvent) {
		const prev = fingers.get(e.pointerId);
		if (!prev) return;
		const now = at(e);
		const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
		fingers.set(e.pointerId, now);
		if (other) {
			const dist = (a: number[]) => Math.max(20, Math.hypot(a[0] - other[0], a[1] - other[1]));
			zoom(dist(now) / dist(prev), (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
		}
		const n = other ? 2 : 1;
		moved = clamp({ ...view, x: view.x - (now[0] - prev[0]) / n / view.k, y: view.y - (now[1] - prev[1]) / n / view.k });
	}
	const up = (e: PointerEvent) => fingers.delete(e.pointerId);
	// Con la rueda sola se sigue bajando por la página; con Ctrl, ⌘ o el pellizco del trackpad, zoom
	function wheel(node: HTMLElement) {
		const on = (e: WheelEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			zoom(Math.exp(-e.deltaY / 120), ...at(e));
		};
		node.addEventListener('wheel', on, { passive: false });
		return () => node.removeEventListener('wheel', on);
	}

	function pick(id: string) {
		picked = picked === id ? null : id;
		moved = null;
	}
	function setYear(y: number | null) {
		year = y;
		picked = null;
		moved = null;
	}

	// ---- Añadir un viaje: se guarda en TripVault ----
	let dialog = $state<HTMLDialogElement>();
	let draft = $state({ nombre: '', ubicacion: '', inicio: '', fin: '' });
	let busy = $state(false);
	function add() {
		draft = { nombre: '', ubicacion: '', inicio: '', fin: '' };
		dialog?.showModal();
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		try {
			const { trip } = await api<{ trip: Trip }>('/api/viajes', { body: draft });
			dialog?.close();
			ui.toast(trip.lugares.length || !draft.ubicacion.trim() ? 'Guardado en TripVault' : 'Guardado en TripVault, pero no ha encontrado ese sitio para el mapa');
			await invalidateAll();
			setYear(trip.estado === 'planeado' ? thisYear : yearOf(trip));
		} catch (err) {
			ui.error(err);
		} finally {
			busy = false;
		}
	}

	const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', ...o }).format(new Date(`${iso}T12:00:00Z`));
	function when(t: Trip): string {
		if (!t.inicio || !t.fin) return 'Sin fecha';
		const y = yearOf(t) === thisYear ? '' : ` ${t.fin.slice(0, 4)}`;
		const end = fmt(t.fin, { day: 'numeric', month: 'short' });
		if (t.inicio === t.fin) return end + y;
		const same = t.inicio.slice(0, 7) === t.fin.slice(0, 7);
		return `${fmt(t.inicio, same ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${end}${y}`;
	}
	function until(t: Trip): string {
		if (!t.inicio) return '';
		const n = daysBetween(today, t.inicio);
		return n === 1 ? 'mañana' : `en ${n} días`;
	}
</script>

{#snippet row(t: Trip)}
	<li>
		<button class="trip" aria-pressed={picked === t.id} disabled={!t.lugares.length} title={t.lugares.length ? undefined : 'Este viaje no tiene ningún sitio en el mapa'} onclick={() => pick(t.id)}>
			<span class="dot" class:plan={t.estado === 'planeado'}></span>
			<span class="txt">
				<span class="name" translate="no">{t.nombre}</span>
				<span class="tiny muted">{when(t)}{#if t.estado === 'en curso'}&nbsp;· ahora{/if}</span>
			</span>
			{#if t.estado === 'planeado' && t.inicio}<span class="mono tiny muted">{until(t)}</span>{/if}
		</button>
		{#if t.url}<a class="open" href={t.url} target="_blank" rel="noreferrer" aria-label="Abrir en TripVault" title="Abrir en TripVault">↗</a>{/if}
	</li>
{/snippet}

<section class="card" aria-label="Viajes">
	<div class="card-head">
		<h2 class="card-title">Viajes</h2>
		{#if viajes.status === 'ok'}
			<div class="tools">
				{#if yearList.length > 1}
					<div class="seg" role="group" aria-label="Año">
						{#each yearList.slice(0, 3) as y}
							<button aria-pressed={year === y} onclick={() => setYear(y)}>{y}</button>
						{/each}
						<button aria-pressed={year === null} onclick={() => setYear(null)}>Todos</button>
					</div>
				{/if}
				<button class="btn btn-soft add" onclick={add} aria-label="Añadir viaje"><Icon name="plus" size={16} stroke={2.2} /><span>Añadir</span></button>
			</div>
		{/if}
	</div>

	{#if viajes.status === 'off'}
		<WidgetNote status="off" text={viajes.hint} />
	{:else if viajes.status === 'error'}
		<WidgetNote status="error" text={viajes.message} />
	{:else}
		<p class="sum">
			<span class="serif big">{sum.viajes}</span>
			<span class="lbl">
				{sum.viajes === 1 ? 'viaje' : 'viajes'}{#if year !== null}&nbsp;en {year}{/if}
				{#if sum.dias}<span class="extra">· {sum.dias} {sum.dias === 1 ? 'día' : 'días'}</span>{/if}
				{#if visited.size}<span class="extra">· {visited.size} {visited.size === 1 ? 'país' : 'países'}</span>{/if}
			</span>
		</p>

		<div class="cols">
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				class="map"
				bind:this={box}
				bind:clientWidth={w}
				bind:clientHeight={h}
				onpointerdown={down}
				onpointermove={move}
				onpointerup={up}
				onpointercancel={up}
				ondblclick={(e) => zoom(2, ...at(e))}
				{@attach wheel}
			>
				{#if w && h}
					<svg viewBox="{view.x - w / 2 / view.k} {view.y - h / 2 / view.k} {w / view.k} {h / view.k}" aria-hidden="true">
						{#each countries as c (c.id)}<path d={c.d} class:on={visited.has(c.id)} />{/each}
					</svg>
					{#each pins as p (p.key)}
						<button
							class="pin"
							class:plan={p.plan}
							class:sel={picked === p.trip.id}
							class:dim={picked && picked !== p.trip.id}
							style="left: {(p.x - view.x) * view.k + w / 2}px; top: {(p.y - view.y) * view.k + h / 2}px"
							title="{p.name} · {p.trip.nombre}"
							aria-label="{p.name} · {p.trip.nombre}"
							onclick={() => pick(p.trip.id)}
						>
							<svg viewBox="0 0 24 30" aria-hidden="true"><path d="M12 1a10 10 0 0 0-10 10c0 7 10 18 10 18s10-11 10-18A10 10 0 0 0 12 1z" /><circle cx="12" cy="11" r="3.6" /></svg>
							{#if picked === p.trip.id && p.trip.lugares.length === 1}<span class="tag">{p.name}</span>{/if}
						</button>
					{/each}
				{/if}
				<div class="ctl">
					<button onclick={() => zoom(1.8)} aria-label="Acercar">+</button>
					<button onclick={() => zoom(1 / 1.8)} aria-label="Alejar">−</button>
					{#if moved || picked}<button class="all" onclick={() => { moved = null; picked = null; }}>Ver todo</button>{/if}
				</div>
			</div>

			<div class="lists">
				<h3>{year === null ? 'Hechos' : `Hechos en ${year}`}</h3>
				{#if done.length}
					<ul>{#each done as t (t.id)}{@render row(t)}{/each}</ul>
				{:else}
					<p class="muted small none">Todavía ninguno este año.</p>
				{/if}
				{#if plans.length}
					<h3>Planeados</h3>
					<ul>{#each plans as t (t.id)}{@render row(t)}{/each}</ul>
				{/if}
			</div>
		</div>
	{/if}
</section>

<dialog class="dlg" bind:this={dialog} aria-labelledby="vj-t">
	<form onsubmit={save}>
		<div class="card-head">
			<h2 class="card-title" id="vj-t">Añadir viaje</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={18} /></button>
		</div>
		<label class="field"><span class="label">Nombre</span><input class="input" bind:value={draft.nombre} required maxlength="160" /></label>
		<label class="field"><span class="label">Dónde, para el mapa</span><input class="input" bind:value={draft.ubicacion} maxlength="160" placeholder="Oporto, Portugal" /></label>
		<div class="pair">
			<div class="field"><label class="label" for="vj-i">Desde</label><DateField id="vj-i" bind:value={draft.inicio} required /></div>
			<div class="field"><label class="label" for="vj-f">Hasta, si son varios</label><DateField id="vj-f" bind:value={draft.fin} min={draft.inicio} /></div>
		</div>
		<span class="small muted">Se guarda en TripVault. Los gastos, las fotos y los participantes se añaden allí.</span>
		<button class="btn btn-dark save" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
	</form>
</dialog>

<style>
	.tools {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.dlg {
		width: min(520px, calc(100vw - 32px));
		border: 1px solid var(--line);
		border-radius: var(--radius-xl);
		padding: 24px;
		background: var(--card);
		color: var(--ink);
		box-shadow: var(--shadow-pop);
	}
	.dlg::backdrop {
		background: rgb(14 15 18 / 0.45);
	}
	.dlg form {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.dlg .card-head {
		margin: 0;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	.save {
		align-self: flex-end;
	}
	.sum {
		display: flex;
		align-items: baseline;
		gap: 10px;
		margin: 0 0 14px;
	}
	.big {
		font-size: 46px;
		line-height: 1;
	}
	.lbl {
		color: var(--muted);
		font-size: 14px;
	}
	.extra {
		white-space: nowrap;
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1.9fr) minmax(220px, 1fr);
		gap: 20px;
	}
	.map {
		position: relative;
		overflow: hidden;
		height: 360px;
		border-radius: var(--radius-lg);
		background: var(--card-2);
		border: 1px solid var(--line);
		cursor: grab;
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
	}
	.map:active {
		cursor: grabbing;
	}
	.map > svg {
		display: block;
		width: 100%;
		height: 100%;
	}
	.map > svg path {
		fill: var(--line);
		stroke: var(--card-2);
		stroke-width: 0.8;
		vector-effect: non-scaling-stroke;
	}
	.map > svg path.on {
		fill: color-mix(in srgb, var(--accent) 60%, var(--line));
	}
	.pin {
		position: absolute;
		width: 24px;
		height: 30px;
		margin: -30px 0 0 -12px;
		padding: 0;
		border: 0;
		background: none;
		cursor: pointer;
	}
	/* Se toca bien con el dedo aunque la chincheta sea pequeña */
	.pin::after {
		content: '';
		position: absolute;
		inset: -6px;
	}
	.pin svg {
		display: block;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.pin path {
		fill: var(--ink);
		stroke: var(--card);
		stroke-width: 1.6;
	}
	.pin circle {
		fill: var(--card);
	}
	.pin.plan path {
		fill: var(--card);
		stroke: var(--ink);
		stroke-width: 1.8;
		stroke-dasharray: 3.2 2.4;
	}
	.pin.plan circle {
		fill: var(--ink);
	}
	.pin.sel {
		z-index: 2;
	}
	.pin.sel path {
		fill: var(--accent);
		stroke: #15161a;
		stroke-dasharray: none;
	}
	.pin.sel circle {
		fill: #15161a;
	}
	.pin.dim {
		opacity: 0.4;
	}
	.tag {
		position: absolute;
		left: 50%;
		bottom: calc(100% + 4px);
		transform: translateX(-50%);
		padding: 2px 8px;
		border-radius: 99px;
		background: var(--hero);
		color: var(--hero-ink);
		font-size: 11px;
		white-space: nowrap;
		pointer-events: none;
	}
	.ctl {
		position: absolute;
		right: 10px;
		bottom: 10px;
		display: flex;
		flex-direction: row-reverse;
		gap: 6px;
	}
	.ctl button {
		min-width: 34px;
		height: 34px;
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: 16px;
		cursor: pointer;
	}
	.ctl .all {
		padding: 0 12px;
		font-size: 13px;
	}
	.lists {
		max-height: 360px;
		overflow-y: auto;
	}
	h3 {
		margin: 0 0 6px;
		font-size: 12px;
		font-weight: 500;
		color: var(--muted);
	}
	ul {
		list-style: none;
		margin: 0 0 16px;
		padding: 0;
	}
	li {
		display: flex;
		align-items: center;
		border-bottom: 1px solid var(--line-soft);
	}
	li:last-child {
		border-bottom: 0;
	}
	.trip {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 9px 6px;
		border: 0;
		border-radius: var(--radius-sm);
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.trip:disabled {
		opacity: 1;
		cursor: default;
	}
	.trip[aria-pressed='true'] {
		background: var(--chip);
	}
	.dot {
		flex-shrink: 0;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--ink);
	}
	.dot.plan {
		background: none;
		border: 1.5px dashed var(--ink);
	}
	.txt {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.name {
		font-weight: 500;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.open {
		padding: 8px;
		color: var(--muted);
		text-decoration: none;
	}
	.none {
		margin: 0;
	}
	@media (max-width: 760px) {
		.add span {
			display: none;
		}
		.add {
			width: 44px;
			padding: 0;
		}
		/* El título y el botón arriba; los años, a lo ancho debajo: caben los que haya */
		section > .card-head {
			flex-wrap: wrap;
		}
		.tools {
			display: contents;
		}
		.tools .seg {
			order: 1;
			display: flex;
			width: 100%;
		}
		.tools .seg button {
			flex: 1;
		}
		.cols {
			grid-template-columns: minmax(0, 1fr);
			gap: 16px;
		}
		.map {
			height: 230px;
		}
		.lists {
			max-height: none;
		}
	}
</style>
