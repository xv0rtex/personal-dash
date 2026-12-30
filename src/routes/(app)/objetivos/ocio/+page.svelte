<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import Cover from '#lib/components/objetivos/Cover.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { formatDuration, longDate, shortDate, todayISO } from '#lib/time.ts';
	import type { Media } from '#lib/server/ocio.ts';
	import type { Film } from '#lib/server/film-rules.ts';

	let { data } = $props();

	let busy = $state(false);
	async function run(call: () => Promise<unknown>, done?: string) {
		busy = true;
		try {
			await call();
			await invalidateAll();
			if (done) ui.toast(done);
			return true;
		} catch (e) {
			ui.error(e);
			return false;
		} finally {
			busy = false;
		}
	}
	const patch = (id: number, body: object, done?: string) => run(() => api(`/api/ocio/${id}`, { method: 'PATCH', body }), done);

	// Las pelis sin carátula (de antes, de TARS o escritas a mano) la reciben al entrar. Si falla, queda la portada dibujada.
	async function posters() {
		if (!data.films || ![...data.pending, ...data.done].some((m) => m.kind === 'peli' && m.poster === null)) return;
		const r = await api<{ filled: number }>('/api/ocio/caratula', { body: {} }).catch(() => null);
		if (r?.filled) await invalidateAll();
	}
	onMount(() => void posters());

	const size = (m: Pick<Media, 'kind' | 'pages' | 'minutes'>) =>
		m.kind === 'libro' ? `Libro${m.pages ? `, ${m.pages} págs.` : ''}` : `Peli${m.minutes ? `, ${formatDuration(m.minutes)}` : ''}`;

	// ---- Leyendo
	const book = $derived(data.reading[0]);
	const left = $derived(data.habit?.goal ? Math.max(0, data.habit.goal - data.habit.today) : 0);
	// Foco admite sesiones de 5 minutos en adelante
	const session = $derived(Math.max(5, Math.ceil(left || data.habit?.goal || 20)));
	let pageNow = $derived<number | null>(book?.page || null);
	const read = () => run(() => api('/api/focus', { body: { subject: `h:${data.habit!.id}`, minutes: session } }), `Foco: ${session} min de lectura`);
	async function savePage(e: SubmitEvent) {
		e.preventDefault();
		if (!book || pageNow === book.page) return;
		if (book.pages && pageNow && pageNow >= book.pages) return finish(book);
		await patch(book.id, { page: pageNow ?? 0 }, 'Página apuntada');
	}

	// ---- Para esta noche
	let n = $state(0);
	const films = $derived(data.tonight?.films ?? []);
	const film = $derived(films[n % Math.max(1, films.length)]);
	const why = $derived.by(() => {
		if (!film) return '';
		const long = film.minutes ? `Dura ${formatDuration(film.minutes)}` : '';
		if (!film.slot) return `${long ? `${long}. ` : ''}Esta noche ya no da tiempo: queda para otro día.`;
		if (!data.tonight?.calendar) return `${long ? `${long}. ` : ''}La apuntaste el ${longDate(film.since).split(', ').at(-1)}.`;
		return `${long ? `${long} y te` : 'Te'} cabe a las ${film.slot.start}, según tu calendario.`;
	});
	const watch = () => run(async () => ui.toast(`En tu calendario, a las ${(await api<{ start: string }>(`/api/ocio/${film.id}/hoy`, { body: {} })).start}`));

	// ---- Ficha: añadir, cambiar y terminar
	type Draft = { id: number | null; kind: 'libro' | 'peli'; title: string; author: string; pages: number | null; minutes: number | null; page: number | null; status: Media['status']; rating: number | null; finished_on: string; poster?: string };
	let dialog: HTMLDialogElement | undefined = $state();
	let draft = $state<Draft | null>(null);
	let sure = $state(false);

	// Buscar la peli por el título y rellenar lo demás. `turn`: solo vale la última respuesta.
	let found = $state<Film[]>([]);
	let looking = $state('');
	let wait: ReturnType<typeof setTimeout> | undefined;
	let turn = 0;
	function stop() {
		clearTimeout(wait);
		turn++;
		found = [];
		looking = '';
	}
	function look() {
		if (draft) draft.poster = undefined;
		if (!data.films || draft?.kind !== 'peli') return;
		stop();
		const q = draft.title.trim();
		if (q.length < 2) return;
		const mine = turn;
		looking = 'Buscando…';
		wait = setTimeout(async () => {
			try {
				const list = await api<Film[]>(`/api/ocio/buscar?q=${encodeURIComponent(q)}`);
				if (mine !== turn) return;
				found = list;
				looking = list.length ? '' : 'No la encuentro: rellénala tú.';
			} catch (e) {
				if (mine === turn) looking = `${(e as Error).message}. Rellénala tú.`;
			}
		}, 350);
	}
	function choose(f: Film) {
		if (!draft) return;
		draft.title = f.title;
		draft.author = f.author ?? '';
		draft.minutes = f.minutes;
		draft.poster = f.poster ?? undefined;
		stop();
	}
	const kind = (k: Draft['kind']) => {
		draft!.kind = k;
		stop();
		look();
	};

	function add() {
		draft = { id: null, kind: 'libro', title: '', author: '', pages: null, minutes: null, page: null, status: 'pending', rating: null, finished_on: todayISO() };
		sure = false;
		dialog?.showModal();
	}
	function edit(m: Media, status = m.status) {
		draft = { id: m.id, kind: m.kind, title: m.title, author: m.author ?? '', pages: m.pages, minutes: m.minutes, page: m.page || null, status, rating: m.rating, finished_on: m.finished_on ?? todayISO(), poster: m.poster || undefined };
		sure = false;
		dialog?.showModal();
	}
	const finish = (m: Media) => edit(m, 'done');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		const d = draft;
		if (!d) return;
		const { id, ...rest } = d;
		const ok = await run(() => (id ? api(`/api/ocio/${id}`, { method: 'PATCH', body: rest }) : api('/api/ocio', { body: rest })), id ? 'Guardado' : 'Añadido');
		if (!ok) return;
		dialog?.close();
		void posters();
	}
	async function remove() {
		if (!draft?.id) return;
		if (!sure) return void (sure = true);
		if (await run(() => api(`/api/ocio/${draft!.id}`, { method: 'DELETE' }), 'Borrado')) dialog?.close();
	}

	let filter = $state<'todo' | 'libro' | 'peli'>('todo');
	const shelf = $derived(data.pending.filter((m) => filter === 'todo' || m.kind === filter));
	const mixed = $derived(new Set(data.pending.map((m) => m.kind)).size > 1);
	const thisYear = $derived(data.done.filter((m) => m.finished_on!.startsWith(data.year)));
	const before = $derived(data.done.filter((m) => !m.finished_on!.startsWith(data.year)));
	let old = $state(false);
</script>

<svelte:head><title>Libros y pelis · dash.</title></svelte:head>

{#snippet row(m: Media)}
	<button class="li" onclick={() => edit(m)}>
		{#if m.poster}<Cover title={m.title} poster={m.poster} thumb />{/if}
		<span class="col"><b translate="no">{m.title}</b><span class="small muted">{m.kind === 'libro' ? 'Libro, terminado' : 'Peli, vista'} el {longDate(m.finished_on!).split(', ').at(-1)}</span></span>
		{#if m.rating !== null}<span class="serif rate" aria-label="Nota: {m.rating}">{m.rating}</span>{/if}
	</button>
{/snippet}

<div class="two">
	<section class="card-hero reading" class:none={!book} aria-label="Leyendo">
		{#if book}
			<button class="cov" onclick={() => edit(book)} aria-label="Editar {book.title}"><Cover title={book.title} author={book.author} /></button>
			<div class="about">
				<span class="lbl">Leyendo</span>
				<h2 class="serif" translate="no">{book.title}</h2>
				{#if book.pages}<div class="prog"><i style:width="{Math.round((book.page / book.pages) * 100)}%"></i></div>{/if}
				<form class="page" onsubmit={savePage}>
					<label class="lbl" for="pg">Página</label>
					<input id="pg" type="number" min="0" max={book.pages ?? undefined} inputmode="numeric" bind:value={pageNow} placeholder="0" />
					{#if book.pages}<span class="lbl">de {book.pages}</span>{/if}
					{#if (pageNow ?? 0) !== book.page}<button class="btn btn-sm hb" disabled={busy}>Guardar</button>{/if}
				</form>
			</div>
		{:else}
			<div class="about">
				<span class="lbl">Leyendo</span>
				<h2 class="serif">Elige el siguiente</h2>
				<p>Toca un libro de tus pendientes y dale a «Empezar».</p>
			</div>
		{/if}
		<div class="act">
			{#if data.habit?.goal}<span>{left ? `Hoy llevas ${data.habit.today} de tus ${data.habit.goal} minutos.` : `Hoy ya has leído tus ${data.habit.goal} minutos.`}</span>{:else}<span></span>{/if}
			<div class="btns">
				{#if book}<button class="btn hb" onclick={() => finish(book)} disabled={busy}>Terminado</button>{/if}
				{#if data.habit?.focus && data.focus.on && !data.focus.busy}<button class="btn btn-accent" onclick={read} disabled={busy}><Icon name="play" size={16} stroke={2.2} />Leer {session} min</button>{/if}
			</div>
		</div>
		{#each data.reading.slice(1) as m (m.id)}
			<button class="also" onclick={() => patch(m.id, { status: 'current' })} disabled={busy}><span class="lbl">También a medias</span><span><span translate="no">{m.title}</span>{m.page ? `, página ${m.page}` : ''}</span></button>
		{/each}
	</section>

	<section class="card night" aria-label="Para esta noche">
		{#if film}
			<div class="tn">
				<Cover title={film.title} author={film.author} poster={film.poster} />
				<div class="col about">
					<span class="small muted">Para esta noche</span>
					<h2 class="serif" translate="no">{film.title}</h2>
					<p class="muted">{why}</p>
				</div>
			</div>
			<div class="btns">
				{#if film.slot && data.tonight?.calendar}<button class="btn btn-dark" onclick={watch} disabled={busy}><Icon name="film" size={16} />Verla hoy</button>{/if}
				<button class="btn btn-soft" onclick={() => finish(data.pending.find((m) => m.id === film.id)!)} disabled={busy}>Ya la he visto</button>
				{#if films.length > 1}<button class="btn btn-soft" onclick={() => n++}>Otra</button>{/if}
			</div>
		{:else}
			<div class="col about">
				<span class="small muted">Para esta noche</span>
				<h2 class="serif">¿Qué peli quieres ver?</h2>
				<p class="muted">Apunta las que te recomienden. Aquí te propondré una que quepa en tu noche.</p>
			</div>
			<div class="btns"><button class="btn btn-soft" onclick={() => (add(), (draft!.kind = 'peli'))}><Icon name="plus" size={16} stroke={2.2} />Añadir peli</button></div>
		{/if}
	</section>
</div>

<section class="card">
	<div class="card-head">
		<h2 class="t">Pendientes</h2>
		<div class="btns">
			{#if mixed}
				<div class="seg" role="group" aria-label="Qué enseñar">
					{#each [['todo', 'Todo'], ['libro', 'Libros'], ['peli', 'Pelis']] as const as [k, label] (k)}<button aria-pressed={filter === k} onclick={() => (filter = k)}>{label}</button>{/each}
				</div>
			{/if}
			<button class="btn btn-soft" onclick={add}><Icon name="plus" size={16} stroke={2.2} />Añadir</button>
		</div>
	</div>
	{#if shelf.length}
		<div class="shelf">
			{#each shelf as m (m.id)}
				<button class="item" onclick={() => edit(m)} aria-label="{m.title}, {size(m)}"><Cover title={m.title} author={m.author} poster={m.poster} /><span class="small muted">{size(m)}</span></button>
			{/each}
		</div>
	{:else}
		<p class="muted nope">Nada pendiente. También se lo puedes decir a TARS: «apunta Dune en mis libros».</p>
	{/if}
</section>

{#if data.done.length}
	<section class="card">
		<h2 class="t">Terminados en {data.year}</h2>
		<div class="list">
			{#each thisYear as m (m.id)}{@render row(m)}{:else}<p class="muted nope">Aún ninguno. Sin prisa: lo que cuenta es leer un rato cada día.</p>{/each}
			{#if old}{#each before as m (m.id)}{@render row(m)}{/each}{/if}
		</div>
		{#if before.length && !old}<button class="btn btn-sm btn-soft" onclick={() => (old = true)}>Ver los de antes</button>{/if}
	</section>
{/if}

<!-- Lo piden las condiciones de TMDB: su logo y este aviso, en unos créditos -->
{#if data.films}
	<footer class="credits">
		<a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer"><img src="/tmdb.svg" alt="TMDB" width="50" height="36" /></a>
		<p class="small muted">Créditos: los datos de las pelis son de TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.</p>
	</footer>
{/if}

<dialog class="dlg" bind:this={dialog} onclose={() => ((draft = null), stop())} aria-labelledby="oc-t">
	{#if draft}
		<form onsubmit={save}>
			<div class="card-head">
				<h2 id="oc-t">{draft.id ? (draft.status === 'done' ? '¿Qué te ha parecido?' : 'Cambiar') : 'Añadir a pendientes'}</h2>
				<button type="button" class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={18} /></button>
			</div>
			{#if !draft.id}
				<div class="seg" role="group" aria-label="Qué es">
					<button type="button" aria-pressed={draft.kind === 'libro'} onclick={() => kind('libro')}>Libro</button>
					<button type="button" aria-pressed={draft.kind === 'peli'} onclick={() => kind('peli')}>Peli</button>
				</div>
			{/if}
			<label class="field"><span class="label">Título</span><input class="input" bind:value={draft.title} oninput={look} required maxlength="160" autocomplete="off" /></label>
			{#if found.length}
				<div class="found" role="group" aria-label="Pelis encontradas">
					{#each found as f (f.id)}
						<button type="button" onclick={() => choose(f)}><Cover title={f.title} poster={f.poster} thumb /><span class="col"><b translate="no">{f.title}{f.year ? ` (${f.year})` : ''}</b><span class="small muted" translate="no">{[f.author, f.minutes && formatDuration(f.minutes)].filter(Boolean).join(' · ')}</span></span></button>
					{/each}
				</div>
			{:else if looking}<span class="small muted" role="status">{looking}</span>{/if}
			<div class="pair">
				<label class="field"><span class="label">{draft.kind === 'libro' ? 'Autor' : 'Director'}</span><input class="input" bind:value={draft.author} oninput={() => (draft!.poster = undefined)} maxlength="120" /></label>
				{#if draft.kind === 'libro'}
					<label class="field"><span class="label">Páginas</span><input class="input mono" type="number" min="1" inputmode="numeric" bind:value={draft.pages} /></label>
				{:else}
					<label class="field"><span class="label">Minutos</span><input class="input mono" type="number" min="1" inputmode="numeric" bind:value={draft.minutes} /></label>
				{/if}
			</div>
			{#if draft.id}
				<div class="field">
					<span class="label">Cómo va</span>
					<div class="seg" role="group" aria-label="Cómo va">
						<button type="button" aria-pressed={draft.status === 'pending'} onclick={() => (draft!.status = 'pending')}>Pendiente</button>
						{#if draft.kind === 'libro'}<button type="button" aria-pressed={draft.status === 'current'} onclick={() => (draft!.status = 'current')}>Leyendo</button>{/if}
						<button type="button" aria-pressed={draft.status === 'done'} onclick={() => (draft!.status = 'done')}>{draft.kind === 'libro' ? 'Terminado' : 'Vista'}</button>
					</div>
				</div>
			{/if}
			{#if draft.status === 'done'}
				<div class="field">
					<span class="label">Tu nota, si quieres</span>
					<div class="marks" role="group" aria-label="Nota del 0 al 10">
						{#each Array.from({ length: 11 }, (_, i) => i) as i (i)}<button type="button" aria-pressed={draft.rating === i} onclick={() => (draft!.rating = draft!.rating === i ? null : i)}>{i}</button>{/each}
					</div>
				</div>
				<div class="field"><label class="label" for="oc-f">Cuándo</label><DateField id="oc-f" bind:value={draft.finished_on} max={todayISO()} /></div>
			{/if}
			<div class="end">
				{#if draft.id}<button type="button" class="btn {sure ? 'btn-danger' : 'btn-ghost'}" onclick={remove} disabled={busy}>{sure ? '¿Seguro? Borrar' : 'Borrar'}</button>{/if}
				{#if draft.id && draft.kind === 'libro' && draft.status === 'pending'}<button type="button" class="btn btn-soft" disabled={busy} onclick={async () => (await patch(draft!.id!, { status: 'current' }, 'A leer')) && dialog?.close()}>Empezar</button>{/if}
				<button class="btn btn-dark" disabled={busy}>{draft.id ? 'Guardar' : 'Añadir'}</button>
			</div>
		</form>
	{/if}
</dialog>

<style>
	.two {
		display: grid;
		grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
		gap: 20px;
	}
	.reading {
		display: grid;
		grid-template-columns: 190px minmax(0, 1fr);
		gap: 28px 32px;
		align-items: center;
		padding: 36px 40px;
	}
	.reading.none {
		grid-template-columns: minmax(0, 1fr);
	}
	.cov {
		border: 0;
		padding: 0;
		background: none;
	}
	.about {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}
	.about p {
		margin: 0;
	}
	.about h2 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	.reading p,
	.act > span {
		color: var(--hero-text);
	}
	.lbl {
		font-size: 13px;
		color: var(--hero-muted);
	}
	.prog {
		height: 8px;
		border-radius: 9px;
		background: var(--hero-line);
		overflow: hidden;
	}
	.prog i {
		display: block;
		height: 100%;
		border-radius: 9px;
		background: var(--accent);
	}
	.page {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 44px;
	}
	.page input {
		width: 72px;
		height: 44px;
		border: 1px solid var(--hero-line);
		border-radius: 12px;
		background: var(--hero-chip);
		color: var(--hero-ink);
		text-align: center;
		font-size: 16px;
		appearance: textfield;
	}
	.page input::-webkit-inner-spin-button {
		appearance: none;
	}
	.hb {
		background: var(--hero-chip);
		border-color: transparent;
		color: var(--hero-ink);
	}
	.act {
		grid-column: 1 / -1;
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 12px;
	}
	.btns {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.also {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		border: 0;
		border-top: 1px solid var(--hero-line);
		padding: 16px 0 0;
		background: none;
		text-align: left;
	}
	.night {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 20px;
	}
	.tn {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		gap: 22px;
		align-items: center;
	}
	.night h2 {
		font-size: 38px;
	}
	.col {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.t,
	.dlg h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
	}
	.shelf {
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: 22px 18px;
	}
	.item {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
	}
	.nope {
		margin: 0;
	}
	.list {
		margin-top: 10px;
	}
	.list .nope {
		padding: 8px 0;
	}
	.li {
		width: 100%;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 0;
		border: 0;
		border-top: 1px solid var(--line);
		background: none;
		text-align: left;
	}
	.li b {
		font-weight: 500;
	}
	.li .col {
		flex: 1;
	}
	.rate {
		font-size: 28px;
		line-height: 1;
	}
	.dlg {
		width: min(480px, calc(100vw - 32px));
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
	.dlg .seg {
		align-self: flex-start;
	}
	.credits {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 4px 8px;
	}
	.credits a {
		flex: none;
	}
	.credits img {
		display: block;
	}
	.found {
		display: flex;
		flex-direction: column;
		max-height: 264px;
		overflow-y: auto;
		border: 1px solid var(--line);
		border-radius: 14px;
	}
	.found button {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 14px;
		border: 0;
		background: none;
		text-align: left;
	}
	.found button + button {
		border-top: 1px solid var(--line);
	}
	.found button:hover {
		background: var(--chip);
	}
	.found b {
		font-weight: 500;
	}
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 110px;
		gap: 12px;
	}
	.marks {
		display: grid;
		grid-template-columns: repeat(11, minmax(0, 1fr));
		gap: 4px;
	}
	.marks button {
		height: 44px;
		padding: 0;
		border: 0;
		border-radius: 10px;
		background: var(--chip);
		font-size: 14px;
		font-variant-numeric: tabular-nums;
	}
	.marks button[aria-pressed='true'] {
		background: var(--pop-bg);
		color: var(--pop-ink);
	}
	.end {
		display: flex;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 8px;
	}
	.end .btn-ghost,
	.end .btn-danger {
		margin-right: auto;
	}
	@media (max-width: 899px) {
		.two {
			grid-template-columns: minmax(0, 1fr);
			gap: 16px;
		}
		.reading {
			grid-template-columns: 104px minmax(0, 1fr);
			gap: 18px;
			padding: 24px 20px;
		}
		.about h2 {
			font-size: 40px;
		}
		.tn {
			grid-template-columns: 104px minmax(0, 1fr);
			gap: 18px;
		}
		.night h2 {
			font-size: 32px;
		}
		.shelf {
			grid-template-columns: repeat(3, minmax(0, 1fr));
			gap: 16px 12px;
		}
		.card-head {
			flex-wrap: wrap;
		}
	}
</style>
