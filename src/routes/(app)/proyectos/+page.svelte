<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import ProjectCard from '#lib/components/ProjectCard.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import {
		AREA_LABEL,
		AREAS,
		areasFor,
		daysUntil,
		dueLabel,
		SIZE_LABEL,
		SIZES,
		STATUS_HINT,
		STATUS_LABEL,
		STATUSES,
		type ProjectArea,
		type ProjectSize,
		type ProjectStatus
	} from '#lib/projects.ts';
	import type { Project } from '#lib/server/projects.ts';

	let { data } = $props();

	// Personal, Uni o Trabajo: lo que diga la dirección (?area=uni, desde un aviso) o lo último que elegiste
	const AREA_KEY = 'vida.proyectos.area';
	const areas = $derived(areasFor(data.features));
	const fromUrl = () => {
		const q = page.url.searchParams.get('area');
		return (areasFor(data.features) as readonly string[]).includes(q ?? '') ? (q as ProjectArea) : null;
	};
	let area = $state<ProjectArea>(fromUrl() ?? 'personal');
	onMount(() => {
		if (fromUrl()) return;
		try {
			const v = localStorage.getItem(AREA_KEY);
			if (v && v !== 'personal' && (areas as readonly string[]).includes(v)) setArea(v as ProjectArea, false);
		} catch {
			/* sin almacenamiento */
		}
	});
	function setArea(a: ProjectArea, remember = true) {
		area = a;
		tagFilter = null;
		picked = null;
		if (remember)
			try {
				localStorage.setItem(AREA_KEY, a);
			} catch {
				/* sin almacenamiento */
			}
		if (page.url.searchParams.has('area')) {
			const u = new URL(page.url.href);
			u.searchParams.delete('area');
			replaceState(u, {});
		}
		const n = data.projects.filter((p) => p.area === a);
		tab = n.some((p) => p.status === 'progress') || !n.some((p) => p.status === 'idea') ? 'progress' : 'idea';
	}

	let tab = $state<ProjectStatus>('progress');
	let idea = $state('');
	let adding = $state(false);
	let showAllDone = $state(false);
	let tagFilter = $state<string | null>(null);
	let pickSize = $state<ProjectSize | null>(null);
	let picked = $state<number | null>(null);

	const inArea = $derived(data.projects.filter((p) => p.area === area));
	const areaCount = $derived(Object.fromEntries(AREAS.map((a) => [a, data.projects.filter((p) => p.area === a && p.status !== 'done').length])) as Record<ProjectArea, number>);
	const projects = $derived(tagFilter ? inArea.filter((p) => p.tags.includes(tagFilter!)) : inArea);
	// En la uni manda la fecha: lo que vence antes, arriba
	const sorted = $derived(
		area !== 'personal'
			? [...projects].sort((a, b) => (a.next_due?.date ?? '9999').localeCompare(b.next_due?.date ?? '9999'))
			: projects
	);
	const by = $derived(Object.fromEntries(STATUSES.map((s) => [s, sorted.filter((p) => p.status === s)])) as Record<ProjectStatus, Project[]>);
	const allTags = $derived([...new Set(inArea.flatMap((p) => p.tags))].sort());
	const active = $derived(by.progress.length);

	// Si no hay nada en marcha, abre en las ideas
	let initialized = false;
	$effect(() => {
		if (initialized) return;
		initialized = true;
		if (inArea.filter((p) => p.status === 'progress').length === 0) tab = 'idea';
	});

	// Próximas entregas y exámenes (calendario de la uni + fechas de los proyectos de la uni)
	const today = new Date();
	const KIND_LABEL: Record<string, string> = { exam: 'Examen', entrega: 'Entrega', event: 'Uni', step: 'Paso', project: 'Entrega' };
	const upcoming = $derived(data.deadlines.filter((d) => daysUntil(d.date, today) >= -7));
	const weekCount = $derived(upcoming.filter((d) => daysUntil(d.date, today) >= 0 && daysUntil(d.date, today) <= 7).length);
	let showAllDue = $state(false);
	const dueShown = $derived(showAllDue ? upcoming : upcoming.slice(0, 6));

	// Un evento del calendario de la uni → proyecto (para ir apuntando qué llevas hecho)
	let linking = $state<string | null>(null);
	async function toProject(d: (typeof data.deadlines)[number]) {
		linking = d.key;
		try {
			const p = await api<{ id: number }>('/api/projects', {
				body: { title: d.title, area: 'uni', status: 'idea', due_date: d.date, source_ref: d.key }
			});
			ui.toast('Añadido a Proyectos');
			await goto(`/proyectos/${p.id}`);
		} catch (e) {
			ui.error(e);
		} finally {
			linking = null;
		}
	}
	const tone = (date: string) => {
		const n = daysUntil(date, today);
		return n < 0 ? 'late' : n <= 2 ? 'soon' : n <= 7 ? 'week' : '';
	};

	async function capture(e: SubmitEvent) {
		e.preventDefault();
		const title = idea.trim();
		if (!title) return;
		adding = true;
		try {
			await api('/api/projects', { body: { title, status: 'idea', area } });
			idea = '';
			ui.toast(area === 'uni' ? 'Apuntado en la uni' : area === 'trabajo' ? 'Apuntado en el trabajo' : 'Idea apuntada');
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			adding = false;
		}
	}

	async function move(p: Project, status: ProjectStatus) {
		try {
			await api('/api/projects', { method: 'PATCH', body: { id: p.id, status } });
			ui.toast(
				status === 'progress' ? `A por ello: ${p.title}` : status === 'done' ? `Terminado: ${p.title}` : `${p.title} → ${STATUS_LABEL[status].toLowerCase()}`
			);
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}

	async function surprise() {
		const pool = inArea.filter((p) => p.status === 'idea' && (!pickSize || p.size === pickSize || !p.size));
		if (!pool.length) {
			ui.toast(pickSize ? `No hay ideas de «${SIZE_LABEL[pickSize].toLowerCase()}»` : 'No hay ideas apuntadas', 'error');
			return;
		}
		// Si hay alguna del tamaño exacto, prioriza esas
		const exact = pickSize ? pool.filter((p) => p.size === pickSize) : pool;
		const from = exact.length ? exact : pool;
		let pick = from[Math.floor(Math.random() * from.length)];
		if (from.length > 1 && pick.id === picked) pick = from.find((p) => p.id !== picked)!;
		picked = null;
		tab = 'idea';
		tagFilter = null;
		await tick();
		picked = pick.id;
		document.getElementById(`p-${pick.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	const doneList = $derived(showAllDone ? by.done : by.done.slice(0, 6));
</script>

<svelte:head><title>Proyectos · dash.</title></svelte:head>

<div class="head">
	<div>
		<h1 class="serif">Proyectos</h1>
		<p class="sub">
			{#if inArea.length === 0}
				{area === 'uni' ? 'Las asignaturas, prácticas y el TFG, con sus fechas.' : area === 'trabajo' ? 'Lo del trabajo: tareas, entregables y formaciones, con sus fechas.' : 'Apunta aquí cualquier idea que te venga por la calle.'}
			{:else if area === 'uni'}
				{active === 0 ? 'Nada en marcha' : active === 1 ? '1 en marcha' : `${active} en marcha`} ·
				{weekCount === 1 ? '1 fecha esta semana' : `${weekCount} fechas esta semana`}
			{:else}
				{active === 0 ? 'Nada en marcha' : active === 1 ? '1 en marcha' : `${active} en marcha`} ·
				{by.idea.length} {by.idea.length === 1 ? 'idea esperando' : 'ideas esperando'}
			{/if}
		</p>
	</div>
	<div class="head-acts">
		{#if areas.length > 1}
		<div class="areas seg" role="tablist" aria-label="Áreas">
			{#each areas as a}
				<button role="tab" aria-selected={area === a} class:on={area === a} onclick={() => setArea(a)}>
					{AREA_LABEL[a]}<span class="n">{areaCount[a]}</span>
				</button>
			{/each}
		</div>
		{/if}
		<button class="btn btn-dark" onclick={() => (ui.projectDialog = { mode: 'new', status: tab === 'done' ? 'idea' : tab, area })}>
			<Icon name="plus" size={16} /><span class="nl">Nuevo</span>
		</button>
	</div>
</div>

<div class="top" class:uni={area !== 'personal'}>
	<form class="capture card" onsubmit={capture}>
		<Icon name="sparkle" size={18} />
		<label class="sr-only" for="idea">Nueva idea</label>
		<input
			id="idea"
			bind:value={idea}
			placeholder={area === 'uni' ? 'Apunta una práctica, un trabajo…' : area === 'trabajo' ? 'Apunta una tarea del curro…' : 'Apunta una idea…'}
			autocomplete="off"
			maxlength="120"
			disabled={adding}
		/>
		<button class="btn btn-sm btn-dark" disabled={adding || !idea.trim()}>Apuntar</button>
	</form>

	{#if area === 'uni'}
	<div class="dues card card-hero">
		<div class="dues-head">
			<span class="free-title serif">Próximas fechas</span>
			{#if !data.uniCalendar}<a class="free-sub" href="/ajustes/universidad">Elige el calendario de la uni</a>{/if}
		</div>
		{#if upcoming.length}
			<ul style="--rows: {Math.ceil(dueShown.length / 2)}">
				{#each dueShown as d (d.key)}
					<li>
						<a
							class="row"
							href={d.project_id ? `/proyectos/${d.project_id}` : d.note ? `/cerebro?nota=${encodeURIComponent(d.note)}` : (d.link ?? '/ajustes/universidad')}
							target={d.project_id ? undefined : d.link ? '_blank' : undefined}
							rel="noopener noreferrer"
						>
							<span class="dk {d.kind}">{KIND_LABEL[d.kind]}</span>
							<span class="dt" title={d.load?.pace ? `Para llegar: ${d.load.pace}` : undefined}
								>{d.title}{#if d.kind === 'step'}<span class="dp">{` · ${d.project}`}</span>{/if}{#if d.load && d.load.state !== 'none'}<span class="dp" class:behind={d.load.state === 'behind'}
										>{` · ${d.load.label}`}{#if d.load.state === 'behind'}{' · vas tarde'}{/if}</span
									>{/if}</span
							>
							<span class="dd {tone(d.date)}">{dueLabel(d.date, today)}{d.time ? ` · ${d.time}` : ''}</span>
						</a>
						{#if d.source === 'calendar' && !d.project_id}
							<button class="to-pj" onclick={() => toProject(d)} disabled={linking === d.key} aria-label="Añadir «{d.title}» a proyectos" title="Añadir a proyectos">
								<Icon name="plus" size={14} />
							</button>
						{:else if d.source === 'calendar'}
							<span class="in-pj" title="Ya está en Proyectos"><Icon name="folder" size={13} /></span>
						{:else}
							<span class="in-pj"></span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if upcoming.length > 6}
				<button class="more light" onclick={() => (showAllDue = !showAllDue)}>{showAllDue ? 'Ver menos' : `Ver las ${upcoming.length}`}</button>
			{/if}
		{:else}
			<p class="free-sub none">Nada en los próximos dos meses.</p>
		{/if}
	</div>
	{:else if area === 'personal'}
	<!-- «¿Rato libre?» solo para lo personal (en el trabajo no se elige por ganas) -->
	<div class="free card card-hero">
		<div class="free-txt">
			<span class="free-title serif">¿Rato libre?</span>
			<span class="free-sub">Tengo…</span>
		</div>
		<div class="free-opts">
			{#each SIZES as s}
				<button class="fp" aria-pressed={pickSize === s} onclick={() => (pickSize = pickSize === s ? null : s)}>{SIZE_LABEL[s]}</button>
			{/each}
			<button class="fp go" onclick={surprise}><Icon name="sparkle" size={14} />Elige por mí</button>
		</div>
	</div>
	{/if}
</div>

{#if allTags.length}
	<div class="tags" role="group" aria-label="Filtrar por etiqueta">
		<button class="pill" class:active={!tagFilter} onclick={() => (tagFilter = null)}>Todos</button>
		{#each allTags as t}
			<button class="pill mono" class:active={tagFilter === t} onclick={() => (tagFilter = tagFilter === t ? null : t)}>#{t}</button>
		{/each}
	</div>
{/if}

<div class="tabs seg" role="tablist" aria-label="Estado">
	{#each STATUSES as s}
		<button role="tab" aria-selected={tab === s} class:on={tab === s} onclick={() => (tab = s)}>
			<i class="d st-{s}"></i>{STATUS_LABEL[s]}<span class="n">{by[s].length}</span>
		</button>
	{/each}
</div>

<div class="board">
	{#each STATUSES as s}
		<section class="col" class:shown={tab === s} aria-label={STATUS_LABEL[s]}>
			<header class="col-head">
				<h2><i class="d st-{s}"></i>{STATUS_LABEL[s]}<span class="n">{by[s].length}</span></h2>
				<button class="add" onclick={() => (ui.projectDialog = { mode: 'new', status: s, area })} aria-label="Nuevo en {STATUS_LABEL[s]}">
					<Icon name="plus" size={16} />
				</button>
			</header>
			<div class="list">
				{#each s === 'done' ? doneList : by[s] as p (p.id)}
					<ProjectCard project={p} {move} highlight={picked === p.id} />
				{:else}
					<p class="empty">{STATUS_HINT[s]}</p>
				{/each}
				{#if s === 'done' && by.done.length > 6}
					<button class="more" onclick={() => (showAllDone = !showAllDone)}>
						{showAllDone ? 'Ver menos' : `Ver los ${by.done.length}`}
					</button>
				{/if}
			</div>
		</section>
	{/each}
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.sub {
		margin: 8px 0 0;
		color: var(--muted);
		font-size: 14px;
	}
	.top {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 14px;
		align-items: start;
	}
	.capture {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 10px 10px 20px;
		border-radius: 22px;
		color: var(--muted);
	}
	.capture input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		font: inherit;
		font-size: 16px;
		color: var(--ink);
		height: 40px;
	}
	.head-acts {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.areas button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.areas button.on {
		background: var(--ink);
		color: var(--bg);
	}
	.areas button.on .n {
		color: inherit;
		opacity: 0.7;
	}
	/* En la uni, la captura arriba y las fechas debajo, a todo el ancho (sin huecos) */
	.top.uni {
		grid-template-columns: 1fr;
	}
	.dues {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 16px 14px 12px 22px;
		border-radius: 22px;
	}
	.dues-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
	}
	.dues-head a {
		color: var(--hero-muted);
	}
	.dues ul {
		list-style: none;
		margin: 0 0 0 -8px;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		/* Por columnas, para que se lea en orden de fecha de arriba abajo */
		grid-template-rows: repeat(var(--rows, 3), auto);
		grid-auto-flow: column;
		gap: 2px 24px;
	}
	.dues li {
		display: flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		border-radius: 12px;
	}
	.dues li:hover {
		background: var(--hero-chip);
	}
	.row {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		gap: 10px;
		padding: 8px 4px 8px 8px;
		color: var(--hero-text);
		text-decoration: none;
		font-size: 13px;
	}
	.to-pj,
	.in-pj {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		flex-shrink: 0;
		border-radius: 99px;
		color: var(--hero-muted);
	}
	.to-pj {
		border: 0;
		background: transparent;
		padding: 0;
		cursor: pointer;
	}
	.to-pj:hover,
	.to-pj:focus-visible {
		background: var(--accent);
		color: var(--on-accent);
	}
	.dk {
		font-size: 10.5px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		padding: 2px 7px;
		border-radius: 99px;
		background: var(--hero-chip);
		color: var(--hero-muted);
	}
	.dk.exam {
		background: var(--accent);
		color: var(--on-accent);
	}
	.dt {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--hero-ink);
	}
	.dp {
		color: var(--hero-muted);
	}
	.dp.behind {
		color: #ff9b85;
	}
	.dd {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--hero-muted);
		white-space: nowrap;
	}
	.dd.soon,
	.dd.late {
		color: #ff9b85;
		font-weight: 600;
	}
	.dd.week {
		color: var(--hero-ink);
	}
	.none {
		margin: 4px 0 6px;
	}
	.more.light {
		color: var(--hero-muted);
		align-self: flex-start;
		padding: 4px 0;
	}
	.free {
		display: flex;
		align-items: center;
		gap: 18px;
		padding: 12px 12px 12px 22px;
		border-radius: 22px;
	}
	.free-txt {
		display: flex;
		flex-direction: column;
		line-height: 1.1;
	}
	.free-title {
		font-size: 24px;
		color: var(--hero-ink);
		white-space: nowrap;
	}
	.free-sub {
		font-size: 12px;
		color: var(--hero-muted);
	}
	.free-opts {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.fp {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 36px;
		padding: 0 14px;
		border-radius: 99px;
		border: 0;
		background: var(--hero-chip);
		color: var(--hero-text);
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
	}
	.fp[aria-pressed='true'] {
		background: var(--hero-ink);
		color: var(--hero);
	}
	.fp.go {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.tags {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.d {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 9px;
		flex-shrink: 0;
	}
	.st-idea {
		background: var(--muted-2);
	}
	.st-progress {
		background: var(--accent);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.08);
	}
	.st-waiting {
		background: #f2a33c;
	}
	.st-done {
		background: var(--ok);
	}
	.n {
		font-size: 12px;
		color: var(--muted-2);
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}
	.tabs {
		display: none;
	}
	.board {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 16px;
		align-items: start;
	}
	.col {
		background: var(--line-soft);
		border-radius: 26px;
		padding: 8px;
		min-width: 0;
	}
	.col-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 8px 6px 10px 12px;
	}
	.col-head h2 {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		font-weight: 600;
	}
	.add {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 99px;
		border: 0;
		background: transparent;
		color: var(--muted);
	}
	.add:hover {
		background: var(--card);
		color: var(--ink);
	}
	.list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.empty {
		margin: 0;
		padding: 18px 14px 22px;
		font-size: 13px;
		color: var(--muted);
		border: 1px dashed var(--dash);
		border-radius: 18px;
		text-align: center;
		line-height: 1.4;
	}
	.more {
		border: 0;
		background: transparent;
		color: var(--muted);
		font-size: 13px;
		padding: 8px;
	}

	@media (max-width: 1100px) {
		.board {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
		.top {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.head {
			flex-wrap: wrap;
		}
		.head-acts {
			width: 100%;
		}
		.areas {
			flex: 1;
		}
		.areas button {
			flex: 1;
			justify-content: center;
			padding-inline: 8px;
			min-width: 0;
		}
		.head-acts .btn {
			flex: none;
		}
		.dues ul {
			grid-template-columns: 1fr;
			grid-template-rows: none;
			grid-auto-flow: row;
		}
		/* En el móvil, la fecha debajo del título para que se lea entero */
		.row {
			grid-template-columns: auto minmax(0, 1fr);
			row-gap: 2px;
		}
		.row .dd {
			grid-column: 2;
		}
		.row .dk {
			align-self: start;
			margin-top: 1px;
		}
		.free {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
			padding: 16px;
		}
		.fp.go {
			flex: 1 0 100%;
			justify-content: center;
		}
		.free-txt {
			flex-direction: row;
			align-items: baseline;
			gap: 10px;
		}
		.tags {
			flex-wrap: nowrap;
			overflow-x: auto;
			margin: 0 -16px;
			padding: 0 16px;
			scrollbar-width: none;
		}
		.tabs {
			display: grid;
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
		.tabs button {
			display: flex;
			flex-direction: column;
			align-items: center;
			gap: 3px;
			padding: 8px 2px;
			height: auto;
			font-size: 11.5px;
			white-space: nowrap;
		}
		.tabs .d {
			display: none;
		}
		.tabs button.on {
			background: var(--ink);
			color: var(--bg);
		}
		.tabs button .n {
			font-size: 15px;
			font-weight: 600;
			color: inherit;
			order: -1;
		}
		.board {
			grid-template-columns: 1fr;
		}
		.col {
			display: none;
			background: transparent;
			padding: 0;
		}
		.col.shown {
			display: block;
		}
		.col-head {
			display: none;
		}
	}
</style>
