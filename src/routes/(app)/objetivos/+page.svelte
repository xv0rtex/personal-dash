<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { fmtHabitProgress } from '#lib/habit-fmt.ts';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import Heatmap from '#lib/components/Heatmap.svelte';
	import WeekGrid from '#lib/components/objetivos/WeekGrid.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { DAY_LETTER, formatDuration, longDate, shortDate, weekdayOf } from '#lib/time.ts';
	import type { HeatCell } from '#lib/server/habits.ts';

	let { data } = $props();
	type Habit = (typeof data.habits)[number];
	const num = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as Intl.NumberFormatOptions);

	const goal = (h: Habit) => {
		const min = h.min_goal ? ` · con ${h.min_goal} ${h.kind === 'count' ? (h.unit ?? '') : 'min'} ya cuenta` : '';
		const much = h.kind === 'time' && h.goal ? formatDuration(h.goal) : h.kind === 'count' && h.goal ? `${num.format(h.goal)} ${h.unit ?? ''}`.trim() : '';
		if (h.weekly) return `${much ? `${much}, ` : ''}${h.weekly} ${h.weekly === 1 ? 'vez' : 'veces'} por semana${min}`;
		const every = h.days === '1111111';
		return `${much ? `${much}${h.sleep ? '' : ' al día'}` : every ? 'Todos los días' : [...h.days].flatMap((d, i) => (d === '1' ? [DAY_LETTER[i]] : [])).join(' ')}${min}`;
	};
	const big = (h: Habit): { value: string; of?: string; label: string } => {
		if (h.weekly) return { value: String(h.weekDone), of: `/${h.weekly}`, label: 'esta semana' };
		if (h.kind === 'bool') return { value: String(h.streak), label: h.streak === 1 ? 'día seguido' : 'días seguidos' };
		const v = h.today ?? 0;
		if (h.kind === 'time' && (h.goal ?? 0) >= 60) return { value: v ? `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}` : '–', label: h.sleep ? 'horas anoche' : 'horas hoy' };
		if (h.kind === 'time') return { value: num.format(Math.round(v)), label: 'min hoy' };
		return { value: num.format(v), label: h.sleep ? 'horas anoche' : 'hoy' };
	};
	const pct = (h: Habit) => (h.rates.total.due ? Math.round((h.rates.total.done / h.rates.total.due) * 100) : 0);

	let busy = $state(false);
	async function run(call: () => Promise<unknown>) {
		busy = true;
		try {
			await call();
			await invalidateAll();
			return true;
		} catch (e) {
			ui.error(e);
			return false;
		} finally {
			busy = false;
		}
	}
	const toggle = (h: Habit) => run(() => api(`/api/habits/${h.id}/toggle`, { body: {} }));
	const findSlots = (id: number) => run(() => api(`/api/habits/${id}/plan`, { body: {} }));
	const answer = (id: number, op: string) => run(async () => ui.toast((await api<{ text: string }>('/api/tars', { body: { id, op } })).text));

	// ---- Historial de un hábito: ver el medio año y corregir un día
	let dialog: HTMLDialogElement | undefined = $state();
	let openId = $state<number | null>(null);
	const open = $derived(data.habits.find((h) => h.id === openId));
	let editing = $state<{ date: string; value: number | null } | null>(null);

	function show(id: number, date?: string) {
		openId = id;
		editing = date ? { date, value: data.habits.find((h) => h.id === id)?.history.find((c) => c.date === date)?.value ?? null } : null;
		dialog?.showModal();
	}
	const describe = (h: Habit) => (c: HeatCell) => {
		// Cantidad o tiempo: lo que hiciste ese día («7 h 41 min de 7 h 30 min», «3.961 de 8.000 pasos»)
		if (h.kind !== 'bool') return c.value ? fmtHabitProgress(h, c.value) + (c.level === 3 ? ' ✓' : c.done ? ' · mínimo ✓' : '') + (c.estimated ? ' · estimado' : '') : 'sin datos';
		return c.level === 0 ? 'sin hacer' : 'hecho';
	};
	async function pick(h: Habit, date: string) {
		const cell = h.history.find((c) => c.date === date);
		if (h.kind === 'bool') await run(() => api(`/api/habits/${h.id}`, { method: 'PATCH', body: { date, value: cell?.level === 3 ? null : 1 } }));
		else editing = { date, value: cell?.value ?? null };
	}
	async function saveValue(e: SubmitEvent) {
		e.preventDefault();
		const it = editing;
		if (!it || !open) return;
		if (await run(() => api(`/api/habits/${openId}`, { method: 'PATCH', body: { date: it.date, value: it.value } }))) editing = null;
	}
</script>

<svelte:head><title>Objetivos · dash.</title></svelte:head>

{#if data.habits.length}
	<section class="card-hero hero" aria-label="Tu progreso">
		<div class="lead">
			<div class="today">
				<div>
					<span class="lbl">{longDate(data.today).replace(/^./, (c) => c.toUpperCase())}</span>
					<span class="serif huge">{data.done}<span class="of">/{data.due}</span></span>
					<span class="lbl">hechos hoy</span>
				</div>
				<p>{data.left}</p>
			</div>
			<div class="weeksbox">
				<WeekGrid progress={data.progress} />
				<div class="legend" aria-hidden="true"><i class="k3"></i><span>Semana cumplida</span><i class="k2"></i><span>La mitad o más</span><i class="k1"></i><span>Algo</span></div>
			</div>
		</div>
		{#if data.goals.length}
			<a class="road" href="/entreno" aria-label="Plan de correr">
				{#each data.goals as g (g.label + g.week)}
					<span class="stop"><b>{#if g.done}<Icon name="check" size={16} stroke={2.6} />{/if}{g.label}</b><span class="lbl">{shortDate(g.date)}</span></span>
				{/each}
			</a>
		{/if}
	</section>

	<div class="grid">
		{#each data.habits as h (h.id)}
			{@const b = big(h)}
			<section class="card habit" aria-label={h.name}>
				<div class="top">
					<button class="tick" class:on={h.doneToday} onclick={() => toggle(h)} disabled={busy} aria-pressed={h.doneToday} aria-label="Marcar {h.name} hoy"><Icon name="check" size={18} stroke={2.6} /></button>
					<div class="info">
						<h2 translate="no">{h.name}</h2>
						<span class="small muted">{goal(h)}</span>
					</div>
					<div class="value">
						<span class="serif num">{b.value}{#if b.of}<small>{b.of}</small>{/if}</span>
						<span class="tiny muted">{b.label}</span>
					</div>
				</div>
				<div class="days">
					{#each h.bars as d (d.date)}
						<button onclick={() => (h.kind === 'bool' ? pick(h, d.date) : show(h.id, d.date))} disabled={d.date > data.today || busy} aria-label="Corregir {shortDate(d.date)}">
							<span class="bar"><i class={d.kind} style:height="{d.height}%"></i></span>
							<span class:now={d.date === data.today}>{DAY_LETTER[weekdayOf(d.date)]}</span>
						</button>
					{/each}
				</div>
				{#if h.sessions?.open}
					{@const o = h.sessions.open}
					<div class="offer">
						<span class="small muted">{o.title}</span>
						<p translate="no">{o.body}</p>
						<div class="btns">
							{#each o.buttons as x, i (x.op)}<button class="btn btn-sm {i === 0 ? 'btn-dark' : 'btn-soft'}" onclick={() => answer(o.id, x.op)} disabled={busy}>{x.text}</button>{/each}
						</div>
					</div>
				{:else if h.sessions?.missing && data.calendar}
					<button class="btn btn-sm btn-soft find" onclick={() => findSlots(h.id)} disabled={busy}><Icon name="calendar" size={15} />{busy ? 'Un momento…' : 'Buscar huecos'}</button>
				{/if}
				<div class="foot">
					<span class="small muted">{h.line}</span>
					<button class="more small" onclick={() => show(h.id)}>Historial</button>
				</div>
			</section>
		{/each}
	</div>
	<a class="btn manage" href="/ajustes/habitos"><Icon name="sliders" size={16} />Gestionar hábitos</a>
{:else}
	<section class="card empty">
		<h2 class="serif">¿Por dónde empiezas?</h2>
		<p class="muted">Crea tu primer hábito y aquí verás cómo vas, semana a semana.</p>
		<a class="btn btn-dark" href="/ajustes/habitos">Crear un hábito</a>
	</section>
{/if}

<dialog class="hist" bind:this={dialog} onclose={() => ((openId = null), (editing = null))} aria-labelledby="hist-t">
	{#if open}
		<div class="card-head">
			<h2 id="hist-t" translate="no">{open.name}</h2>
			<button class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={18} /></button>
		</div>
		<div class="stats">
			<div><span class="serif num">{open.streak}</span><span class="tiny muted">{open.weekly ? (open.streak === 1 ? 'semana seguida' : 'semanas seguidas') : open.streak === 1 ? 'día seguido' : 'días seguidos'}</span></div>
			<div><span class="serif num">{open.best}</span><span class="tiny muted">mejor racha</span></div>
			<div><span class="serif num">{pct(open)}<small>%</small></span><span class="tiny muted">12 semanas</span></div>
		</div>
		<Heatmap cells={open.history} max={26} describe={describe(open)} onpick={(d) => pick(open, d)} fit />
		{#if editing}
			<form class="edit" onsubmit={saveValue}>
				<label class="field">
					<span class="label">{shortDate(editing.date)}, {open.kind === 'time' ? 'minutos' : (open.unit ?? 'cantidad')}</span>
					<input class="input mono" type="number" min="0" step="any" inputmode="decimal" bind:value={editing.value} placeholder="0 = borrar" />
				</label>
				<button class="btn btn-dark" disabled={busy}>Guardar</button>
			</form>
		{:else}
			<span class="small muted">Toca un día para corregirlo.</span>
		{/if}
	{/if}
</dialog>

<style>
	.hero {
		padding: 36px 40px;
	}
	.lead {
		display: grid;
		grid-template-columns: 260px minmax(0, 1fr);
		gap: 44px;
		align-items: center;
	}
	.today,
	.today > div {
		display: flex;
		flex-direction: column;
	}
	.today {
		gap: 20px;
	}
	.today > div {
		gap: 6px;
	}
	.today p {
		margin: 0;
		max-width: 30ch;
		color: var(--hero-text);
	}
	.lbl {
		font-size: 13px;
		color: var(--hero-muted);
	}
	.huge {
		font-size: 88px;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.of {
		font-size: 44px;
		color: var(--hero-muted);
	}
	.weeksbox {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.legend {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 6px;
		font-size: 11px;
		color: var(--hero-muted);
	}
	.legend i {
		width: 10px;
		height: 10px;
		border-radius: 3px;
		margin-left: 8px;
	}
	.k3 {
		background: var(--accent);
	}
	.k2 {
		background: #9a9993;
	}
	.k1 {
		background: #56575f;
	}
	.road {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
		gap: 16px;
		margin-top: 28px;
		padding-top: 22px;
		border-top: 1px solid var(--hero-line);
		color: inherit;
		text-decoration: none;
	}
	.stop {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.stop b {
		display: flex;
		align-items: center;
		gap: 8px;
		font-weight: 600;
	}
	.stop :global(svg) {
		color: var(--accent);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
		gap: 20px;
	}
	.habit {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.tick {
		flex: none;
		width: 48px;
		height: 48px;
		border-radius: 15px;
		display: grid;
		place-items: center;
		background: none;
		color: var(--muted);
		border: 1.5px dashed var(--dash);
	}
	.tick.on {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border: 1.5px solid var(--pop-bg);
	}
	h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
	}
	.info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.value {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
		white-space: nowrap;
	}
	.num {
		font-size: 34px;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}
	.num small {
		font-size: 22px;
		color: var(--muted);
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 6px;
	}
	.days button {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 0;
		border: 0;
		background: none;
		text-align: center;
		font-size: 11px;
		color: var(--muted);
		opacity: 1;
	}
	.days .now {
		color: var(--ink);
		font-weight: 600;
	}
	.bar {
		height: 64px;
		display: flex;
		align-items: flex-end;
	}
	.bar i {
		width: 100%;
		min-height: 6px;
		border-radius: 7px;
		background: var(--line);
	}
	.bar .full {
		background: var(--ink);
	}
	.bar .part {
		background: var(--muted);
	}
	.bar .est {
		background: repeating-linear-gradient(45deg, var(--ink) 0 3px, transparent 3px 7px);
		border: 1.5px solid var(--ink);
	}
	.bar .plan {
		background: none;
		border: 1.5px dashed var(--dash);
	}
	.foot {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 12px;
		margin-top: auto;
	}
	.more {
		border: 0;
		background: none;
		padding: 8px 0;
		margin: -8px 0;
		color: var(--ink);
		font-weight: 500;
		text-decoration: underline;
		text-decoration-color: var(--dash);
		text-underline-offset: 3px;
	}
	.find {
		align-self: flex-start;
	}
	.offer {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 14px 16px;
		border-radius: 16px;
		border: 1px solid var(--line);
	}
	.offer p {
		margin: 0;
		white-space: pre-line;
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 4px;
	}
	.manage {
		align-self: center;
	}
	.empty {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 12px;
	}
	.empty h2 {
		font-size: 36px;
		font-weight: 400;
	}
	.empty p {
		margin: 0;
	}
	.hist {
		width: min(560px, calc(100vw - 32px));
		border: 1px solid var(--line);
		border-radius: var(--radius-xl);
		padding: 24px;
		background: var(--card);
		color: var(--ink);
		box-shadow: var(--shadow-pop);
	}
	.hist[open] {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.hist::backdrop {
		background: rgb(14 15 18 / 0.45);
	}
	.hist .card-head {
		margin: 0;
	}
	.stats {
		display: flex;
		gap: 28px;
	}
	.stats div {
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.edit {
		display: flex;
		align-items: flex-end;
		gap: 10px;
	}
	.edit .field {
		flex: 1;
	}
	@media (max-width: 899px) {
		.hero {
			padding: 24px 20px;
		}
		.lead {
			grid-template-columns: minmax(0, 1fr);
			gap: 26px;
		}
		.road {
			grid-template-columns: 1fr 1fr;
		}
		.grid {
			grid-template-columns: minmax(0, 1fr);
			gap: 16px;
		}
		.habit {
			padding: 20px;
		}
		.bar {
			height: 48px;
		}
		.legend {
			justify-content: flex-start;
		}
		.legend i:first-child {
			margin-left: 0;
		}
	}
</style>
