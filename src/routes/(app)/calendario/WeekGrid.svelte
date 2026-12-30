<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import type { CalEvent } from '#lib/server/integrations/google.ts';

	// Semana por horas, como Outlook: las horas en vertical, un día por columna y cada evento
	// ocupando su hueco. Los que se solapan se reparten el ancho. Para semanas con muchas reuniones.
	let {
		days,
		events,
		today,
		onedit,
		onadd
	}: {
		days: { date: string; name: string }[];
		events: CalEvent[];
		today: string;
		onedit: (e: CalEvent) => void;
		onadd: (date: string, time: string) => void;
	} = $props();

	const HOUR = 52; // px por hora
	const MIN_H = 22; // lo más bajo que se pinta un evento corto

	const mins = (iso: string) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));

	type Placed = { e: CalEvent; top: number; height: number; left: number; width: number; short: boolean };

	/** Coloca los eventos de un día: los que se pisan, en columnas dentro de su grupo */
	function layout(date: string): Placed[] {
		const list = events
			.filter((e) => !e.allDay && e.start.slice(0, 10) <= date && e.end.slice(0, 10) >= date && !(e.end.slice(0, 10) === date && mins(e.end) === 0 && e.start.slice(0, 10) !== date))
			.map((e) => {
				const s = e.start.slice(0, 10) < date ? 0 : mins(e.start);
				const en = e.end.slice(0, 10) > date ? 24 * 60 : mins(e.end);
				return { e, s, en: Math.max(en, s + 15) };
			})
			.sort((a, b) => a.s - b.s || b.en - a.en);
		const out: Placed[] = [];
		let group: { s: number; en: number; col: number; e: CalEvent }[] = [];
		let groupEnd = -1;
		const flush = () => {
			const n = Math.max(...group.map((g) => g.col)) + 1;
			for (const g of group) {
				const height = Math.max(MIN_H, ((g.en - g.s) / 60) * HOUR - 2);
				// Se estira hacia la derecha mientras las columnas de al lado estén libres a esa hora
				let span = 1;
				while (g.col + span < n && !group.some((o) => o.col === g.col + span && o.s < g.en && g.s < o.en)) span++;
				out.push({ e: g.e, top: (g.s / 60) * HOUR + 1, height, left: g.col / n, width: span / n, short: g.en - g.s < 45 });
			}
			group = [];
		};
		for (const x of list) {
			if (group.length && x.s >= groupEnd) {
				flush();
				groupEnd = -1;
			}
			// La primera columna libre de este grupo
			const used = new Set(group.filter((g) => g.en > x.s).map((g) => g.col));
			let col = 0;
			while (used.has(col)) col++;
			group.push({ ...x, col });
			groupEnd = Math.max(groupEnd, x.en);
		}
		if (group.length) flush();
		return out;
	}

	const cols = $derived(days.map((d) => ({ ...d, placed: layout(d.date), allDay: events.filter((e) => e.allDay && e.start <= d.date && d.date < e.end) })));
	const hasAllDay = $derived(cols.some((c) => c.allDay.length));

	// La línea de «ahora» en el día de hoy
	let nowMin = $state(0);
	const tick = () => {
		const p = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':');
		nowMin = Number(p[0]) * 60 + Number(p[1]);
	};

	let scroller: HTMLDivElement | undefined = $state();
	onMount(() => {
		tick();
		const t = setInterval(tick, 60_000);
		// Empieza a la vista desde un poco antes de lo primero de la semana (o las 8)
		const first = Math.min(8 * 60, ...cols.flatMap((c) => c.placed.map((p) => (p.top / HOUR) * 60)));
		if (scroller) {
			scroller.scrollTop = Math.max(0, (first / 60 - 0.5) * HOUR);
			// En el móvil, que se vea hoy
			const i = days.findIndex((d) => d.date === today);
			if (i > 0 && scroller.scrollWidth > scroller.clientWidth) scroller.scrollLeft = Math.max(0, i * (scroller.scrollWidth - 52) / 7 - 20);
		}
		return () => clearInterval(t);
	});

	function slotClick(ev: MouseEvent, date: string) {
		if (ev.target !== ev.currentTarget) return;
		const y = ev.offsetY;
		const m = Math.max(0, Math.min(23 * 60 + 30, Math.floor((y / HOUR) * 2) * 30));
		onadd(date, `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
	}

	const past = (e: CalEvent) => new Date(e.end).getTime() < Date.now();
	const hhmm = (iso: string) => iso.slice(11, 16);
	const tint = (c: string | null) => `--c: ${c ?? 'var(--ink)'}`;
</script>

<div class="wg card">
	<div class="scroll" bind:this={scroller}>
		<div class="grid">
			<div class="corner"></div>
			{#each cols as c (c.date)}
				<div class="dh" class:today={c.date === today}>
					<span class="dn">{c.name.slice(0, 3)}</span>
					<span class="num serif">{Number(c.date.slice(8))}</span>
				</div>
			{/each}

			{#if hasAllDay}
				<div class="ad-label small muted">Todo el día</div>
				{#each cols as c (c.date)}
					<div class="ad" class:today={c.date === today}>
						{#each c.allDay as e (e.id)}
							<button class="chip" style={tint(e.color)} onclick={() => onedit(e)} title={e.title}>{e.title}</button>
						{/each}
					</div>
				{/each}
			{/if}

			<div class="hours" style="height: {24 * HOUR}px">
				{#each Array.from({ length: 23 }, (_, i) => i + 1) as h}
					<span class="h mono" style="top: {h * HOUR}px">{String(h).padStart(2, '0')}:00</span>
				{/each}
			</div>
			{#each cols as c (c.date)}
				<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
				<div class="col" class:today={c.date === today} style="height: {24 * HOUR}px; --hour: {HOUR}px" onclick={(ev) => slotClick(ev, c.date)}>
					{#each c.placed as p (p.e.id + c.date)}
						<button
							class="ev"
							class:short={p.short}
							class:past={past(p.e)}
							style="{tint(p.e.color)}; top: {p.top}px; height: {p.height}px; left: calc({p.left * 100}% + 2px); width: calc({p.width * 100}% - 4px)"
							onclick={() => onedit(p.e)}
							title="{p.e.title} · {hhmm(p.e.start)}–{hhmm(p.e.end)}{p.e.location ? ` · ${p.e.location}` : ''}"
						>
							<span class="t" translate="no">{p.e.title}</span>
							{#if !p.short}<span class="m mono">{hhmm(p.e.start)}–{hhmm(p.e.end)}</span>{/if}
							{#if p.height > 70 && p.e.location}<span class="m" translate="no">{p.e.location}</span>{/if}
						</button>
					{/each}
					{#if c.date === today}
						<div class="now" style="top: {(nowMin / 60) * HOUR}px" aria-hidden="true"></div>
					{/if}
				</div>
			{/each}
		</div>
	</div>
</div>

<style>
	.wg {
		padding: 0;
		overflow: hidden;
	}
	.scroll {
		height: calc(100dvh - 250px);
		min-height: 460px;
		overflow: auto;
		overscroll-behavior: contain;
	}
	.grid {
		display: grid;
		grid-template-columns: 52px repeat(7, minmax(110px, 1fr));
		min-width: 100%;
	}
	/* Cabecera y «todo el día» se quedan arriba al bajar */
	.corner,
	.dh {
		position: sticky;
		top: 0;
		z-index: 4;
		background: var(--card);
		border-bottom: 1px solid var(--line);
	}
	.corner {
		left: 0;
		z-index: 5;
	}
	.dh {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 52px;
		padding: 0 6px;
	}
	.dn {
		font-size: 12.5px;
		font-weight: 600;
		color: var(--muted);
		text-transform: capitalize;
	}
	.num {
		font-size: 26px;
		line-height: 1;
	}
	.dh.today .num {
		background: var(--ink);
		color: var(--bg);
		border-radius: 999px;
		min-width: 38px;
		padding: 4px 8px 2px;
		text-align: center;
	}
	.dh.today .dn {
		color: var(--ink);
	}
	.ad-label {
		position: sticky;
		left: 0;
		top: 52px;
		z-index: 5;
		background: var(--card);
		font-size: 10.5px;
		padding: 6px 4px;
		line-height: 1.2;
		border-bottom: 1px solid var(--line);
		text-align: right;
	}
	.ad {
		position: sticky;
		top: 52px;
		z-index: 4;
		background: var(--card);
		max-height: 84px;
		overflow-y: auto;
		display: grid;
		gap: 3px;
		align-content: start;
		padding: 4px 3px;
		border-bottom: 1px solid var(--line);
		border-left: 1px solid var(--line-soft);
		min-width: 0;
	}
	.chip {
		border: 0;
		border-radius: 6px;
		padding: 3px 7px;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		text-align: left;
		color: var(--ink);
		background: color-mix(in srgb, var(--c) 22%, var(--card));
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}
	.hours {
		position: sticky;
		left: 0;
		z-index: 3;
		background: var(--card);
	}
	.h {
		position: absolute;
		right: 6px;
		transform: translateY(-50%);
		font-size: 10.5px;
		color: var(--muted);
	}
	.col {
		position: relative;
		border-left: 1px solid var(--line-soft);
		/* Una raya por hora y otra más suave a la media */
		background-image:
			linear-gradient(to bottom, var(--line-soft) 1px, transparent 1px),
			linear-gradient(to bottom, color-mix(in srgb, var(--line-soft) 45%, transparent) 1px, transparent 1px);
		background-size:
			100% var(--hour),
			100% calc(var(--hour) / 2);
		cursor: cell;
	}
	.col.today {
		background-color: color-mix(in srgb, var(--ink) 3.5%, transparent);
	}
	.ev {
		position: absolute;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 1px;
		overflow: hidden;
		border: 0;
		border-left: 3px solid var(--c);
		border-radius: 6px;
		padding: 3px 6px;
		background: color-mix(in srgb, var(--c) 18%, var(--card));
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
		box-shadow: 0 0 0 1px var(--card);
	}
	.ev:hover {
		z-index: 2;
		background: color-mix(in srgb, var(--c) 30%, var(--card));
	}
	.ev.past {
		opacity: 0.55;
	}
	.t {
		font-size: 12px;
		font-weight: 600;
		line-height: 1.25;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: break-word;
	}
	.short .t {
		-webkit-line-clamp: 1;
		line-clamp: 1;
		font-size: 11.5px;
	}
	.m {
		font-size: 10.5px;
		color: var(--muted);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 100%;
	}
	.now {
		position: absolute;
		left: -1px;
		right: 0;
		z-index: 3;
		height: 2px;
		background: var(--danger-ink);
		pointer-events: none;
	}
	.now::before {
		content: '';
		position: absolute;
		left: -4px;
		top: -4px;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--danger-ink);
	}
	@media (max-width: 720px) {
		.scroll {
			height: calc(100dvh - 300px);
		}
		.grid {
			grid-template-columns: 44px repeat(7, minmax(96px, 1fr));
		}
	}
</style>
