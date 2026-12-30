<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { boldMd, ui } from '#lib/ui.svelte.ts';
	import { shortDate } from '#lib/time.ts';
	import Icon from '#lib/components/Icon.svelte';
	import type { WeeklyReview } from '#lib/server/weekly.ts';

	let { data } = $props();

	let pick = $state(0);
	let busy = $state(false);
	let enabled = $state(false);
	let time = $state('19:00');
	$effect(() => {
		enabled = data.settings.enabled;
		time = data.settings.time;
	});

	const r = $derived<WeeklyReview | null>(data.reviews[pick] ?? null);
	const d = $derived(r?.data ?? null);
	const habitsDone = $derived(d ? d.habits.reduce((a, h) => a + h.done, 0) : 0);
	const habitsPlanned = $derived(d ? d.habits.reduce((a, h) => a + h.planned, 0) : 0);
	const steps = $derived(d ? d.projects.advanced.reduce((a, p) => a + p.steps, 0) : 0);
	const busiest = $derived(d?.agenda ? Math.max(1, ...d.agenda.map((a) => a.events)) : 1);

	async function generate() {
		busy = true;
		try {
			await api('/api/weekly', { body: {} });
			pick = 0;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}

	async function save() {
		try {
			await api('/api/weekly', { method: 'PUT', body: { enabled, time } });
			ui.toast('Guardado');
		} catch (e) {
			ui.error(e);
		}
	}
</script>

<svelte:head><title>Repaso semanal</title></svelte:head>

<div class="page">
	<header class="head">
		<div>
			<h1>Repaso semanal</h1>
			<p class="muted">Cada domingo, Claude mira cómo ha ido la semana y lo que viene.</p>
		</div>
		{#if data.claude}
			<button class="btn btn-dark" onclick={generate} disabled={busy}>{busy ? 'Escribiendo…' : r ? 'Rehacer el de esta semana' : 'Hacer el de esta semana'}</button>
		{/if}
	</header>

	{#if !data.claude}
		<section class="card"><p class="muted">Hace falta Claude para escribir el repaso: añade CLAUDE_CODE_OAUTH_TOKEN.</p></section>
	{:else if !r || !d}
		<section class="card"><p class="muted">Todavía no hay ninguno. Llegará el domingo a las {time}, o hazlo ahora con el botón.</p></section>
	{:else}
		{#if data.reviews.length > 1}
			<nav class="weeks" aria-label="Semanas">
				{#each data.reviews as w, i (w.week)}
					<button class="pill" class:active={i === pick} onclick={() => (pick = i)}>{shortDate(w.week)}</button>
				{/each}
			</nav>
		{/if}

		<section class="card-hero review">
			<span class="label">Semana del {shortDate(d.from)} al {shortDate(d.to)}</span>
			<p class="text" translate="no">{@html boldMd(r.text)}</p>
		</section>

		<div class="stats">
			{#if d.habits.length}
				<div class="stat"><b>{habitsDone}<small>/{habitsPlanned}</small></b><span>hábitos cumplidos</span></div>
			{/if}
			<div class="stat"><b>{steps}</b><span>pasos de proyectos</span></div>
			{#if d.projects.finished.length}<div class="stat"><b>{d.projects.finished.length}</b><span>proyectos terminados</span></div>{/if}
			{#if d.spending}<div class="stat"><b>{d.spending.total.toLocaleString('es-ES', { maximumFractionDigits: 0 })} {d.spending.currency}</b><span>gastado</span></div>{/if}
		</div>

		<div class="cols">
			<div class="col-main">
				{#if d.deadlines.length}
					<section class="card">
						<h2 class="card-title">Lo que vence</h2>
						<ul class="list">
							{#each d.deadlines as x, i (i)}
								<li>
									<span class="nm two"><span class="t" translate="no">{x.title}</span>{#if x.load}<small class:late={x.behind}>{x.load}{#if x.behind}{' · vas tarde'}{/if}</small>{/if}</span>
									<span class="num" class:late={x.overdue}>{shortDate(x.date)}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if d.projects.advanced.length || d.projects.stalled.length}
					<section class="card">
						<h2 class="card-title">Proyectos</h2>
						<ul class="list">
							{#each d.projects.advanced as p (p.id)}
								<li>
									<a class="nm" href="/proyectos/{p.id}" translate="no">{p.title}</a>
									<span class="num" class:ok={p.steps > 0}>{p.steps ? (p.steps === 1 ? '1 paso' : `${p.steps} pasos`) : p.notes === 1 ? '1 apunte' : `${p.notes} apuntes`}</span>
								</li>
							{/each}
							{#each d.projects.stalled as p (p.id)}
								<li>
									<a class="nm" href="/proyectos/{p.id}" translate="no">{p.title}</a>
									<span class="num late">parado {p.days} días</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
			</div>
			<div class="col-side">
				{#if d.habits.length}
					<section class="card">
						<h2 class="card-title">Hábitos</h2>
						<ul class="list">
							{#each d.habits as h (h.name)}
								<li>
									<span class="nm" translate="no">{h.name}</span>
									<span class="bar"><i style="width: {h.planned ? Math.round((h.done / h.planned) * 100) : 0}%"></i></span>
									<span class="num">{h.done}/{h.planned}</span>
								</li>
							{/each}
						</ul>
					</section>
				{/if}
				{#if d.agenda}
					<section class="card">
						<h2 class="card-title">La semana que viene</h2>
						<div class="days">
							{#each d.agenda as a (a.date)}
								<div class="day" title="{a.events} eventos">
									<span class="col"><i style="height: {Math.round((a.events / busiest) * 100)}%"></i></span>
									<b>{a.events}</b>
									<span>{shortDate(a.date).split(' ')[0].replace(',', '')}</span>
								</div>
							{/each}
						</div>
					</section>
				{/if}
			</div>
		</div>
	{/if}

	<section class="card settings">
		<h2 class="card-title">Cuándo</h2>
		<label class="row">
			<input type="checkbox" bind:checked={enabled} onchange={save} />
			<span>Escribirlo y avisarme cada domingo</span>
		</label>
		<label class="row">
			<span>A las</span>
			<input class="input time" type="time" bind:value={time} onchange={save} disabled={!enabled} />
		</label>
		<p class="tiny muted"><Icon name="bell" size={12} /> Te llega por tus avisos (Telegram o la app de Home Assistant) y se queda aquí guardado.</p>
	</section>
</div>

<style>
	.page {
		display: grid;
		gap: 16px;
		max-width: 980px;
		margin: 0 auto;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
		flex-wrap: wrap;
	}
	h1 {
		margin: 0 0 2px;
		font-size: 24px;
	}
	.head p {
		margin: 0;
	}
	.weeks {
		display: flex;
		gap: 6px;
		overflow-x: auto;
	}
	.review {
		padding: 20px;
		border-radius: var(--radius, 16px);
	}
	.review .label {
		font-size: 12px;
		color: var(--hero-muted);
	}
	.review .text {
		margin: 8px 0 0;
		font-size: 16px;
		line-height: 1.55;
		color: var(--hero-ink);
	}
	.review .text :global(br) {
		display: block;
		content: '';
		margin-top: 8px;
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
		gap: 12px;
	}
	.stat {
		border: 1px solid var(--line);
		border-radius: 14px;
		padding: 12px 14px;
		background: var(--card);
		display: grid;
		gap: 2px;
	}
	.stat b {
		font-size: 24px;
		font-variant-numeric: tabular-nums;
	}
	.stat small {
		font-size: 14px;
		color: var(--muted);
		font-weight: 500;
	}
	.stat span {
		font-size: 12.5px;
		color: var(--muted);
	}
	.cols {
		display: grid;
		grid-template-columns: minmax(0, 1.65fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.col-main,
	.col-side {
		display: grid;
		gap: 16px;
		min-width: 0;
	}
	.cols :global(.card) {
		min-width: 0;
	}
	.cols .card-title,
	.settings .card-title {
		margin: 0 0 12px;
	}
	@media (max-width: 760px) {
		.cols {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
	}
	.list li {
		display: flex;
		align-items: center;
		gap: 12px;
		font-size: 14px;
		min-width: 0;
	}
	.nm {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--ink);
		text-decoration: none;
	}
	a.nm:hover {
		text-decoration: underline;
	}
	.nm small {
		color: var(--muted);
	}
	.nm.two {
		display: grid;
		white-space: normal;
	}
	.nm.two .t {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.nm.two small {
		font-size: 12px;
	}
	.num {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.num.ok {
		color: var(--ink);
	}
	.late {
		color: var(--danger-ink) !important;
	}
	.bar {
		width: 80px;
		height: 6px;
		border-radius: 3px;
		background: var(--chip);
		overflow: hidden;
		flex: none;
	}
	.bar i {
		display: block;
		height: 100%;
		background: var(--ink);
		border-radius: 3px;
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 6px;
	}
	.day {
		display: grid;
		justify-items: center;
		gap: 3px;
		font-size: 11.5px;
		color: var(--muted);
	}
	.day b {
		font-size: 12px;
		color: var(--ink);
	}
	.col {
		height: 60px;
		width: 100%;
		max-width: 28px;
		display: flex;
		align-items: flex-end;
		background: var(--chip);
		border-radius: 6px;
		overflow: hidden;
	}
	.col i {
		display: block;
		width: 100%;
		background: var(--ink);
		border-radius: 6px 6px 0 0;
		min-height: 2px;
	}
	.settings .row {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 8px;
		font-size: 14px;
	}
	.time {
		width: 140px;
	}
	.settings .tiny {
		margin: 0;
		display: flex;
		gap: 6px;
		align-items: center;
	}
</style>
