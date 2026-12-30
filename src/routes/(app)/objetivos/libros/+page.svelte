<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// A la izquierda los libros y a la derecha las pelis y las series. En el móvil, una cosa o la otra.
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
	import type { Book } from '#lib/server/book-rules.ts';
	import { shrink, uploadPhoto } from '#lib/photo.ts';

	let { data } = $props();
	let side = $state<'libros' | 'pantalla'>('libros');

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

	// Lo que no tiene portada o páginas (de antes, de TARS o escrito a mano) las recibe al entrar. Si falla, queda la portada dibujada.
	async function posters() {
		if (![...data.reading, ...data.books.pending, ...data.books.done, ...data.screen.pending, ...data.screen.done].some((m) => (m.kind === 'libro' ? m.poster === null || (m.pages === null && !m.pages_looked) : m.poster === null && data.tmdb))) return;
		const r = await api<{ filled: number }>('/api/ocio/caratula', { body: {} }).catch(() => null);
		if (r?.filled) await invalidateAll();
	}
	onMount(() => void posters());

	const size = (m: Pick<Media, 'kind' | 'pages' | 'minutes' | 'status'>) =>
		m.kind === 'libro' ? (m.pages ? `${m.pages} págs.` : '') : m.kind === 'serie' ? (m.status === 'current' ? 'Serie, viéndola' : 'Serie') : m.minutes ? formatDuration(m.minutes) : 'Peli';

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
	type Draft = { id: number | null; kind: Media['kind']; title: string; author: string; pages: number | null; minutes: number | null; page: number | null; status: Media['status']; rating: number | null; finished_on: string; poster?: string; photo?: { file: File; url: string } };
	let dialog: HTMLDialogElement | undefined = $state();
	let draft = $state<Draft | null>(null);
	let sure = $state(false);

	// Buscar por el título: la peli rellena lo demás y el libro, su portada. `turn`: solo vale la última respuesta.
	let found = $state<Film[]>([]);
	let covers = $state<Book[]>([]);
	// Si has tocado el título, elegir una portada también lo pone bien escrito
	let typed = false;
	// Las páginas las ha puesto la búsqueda, no tú: con otro libro u otra edición se cambian
	let auto = $state(false);
	let looking = $state('');
	let wait: ReturnType<typeof setTimeout> | undefined;
	let turn = 0;
	function stop() {
		clearTimeout(wait);
		turn++;
		found = [];
		covers = [];
		looking = '';
	}
	function retitle() {
		typed = true;
		if (auto && draft) draft.pages = null;
		auto = false;
		// Otro título, otra portada; tu foto se queda
		if (draft && !draft.poster?.startsWith('foto:')) draft.poster = undefined;
		look();
	}
	function look() {
		if (!draft || (draft.kind !== 'libro' && !data.tmdb)) return;
		stop();
		const book = draft.kind === 'libro';
		const q = draft.title.trim();
		if (q.length < 2) return;
		const mine = turn;
		looking = 'Buscando…';
		wait = setTimeout(async () => {
			try {
				const list = await api<(Film | Book)[]>(`/api/ocio/buscar?q=${encodeURIComponent(q)}${book ? '&k=libro' : ''}`);
				if (mine !== turn) return;
				if (book) covers = list as Book[];
				else found = list as Film[];
				looking = list.length ? '' : book ? 'No encuentro su portada: ponle una foto si quieres.' : 'No la encuentro: rellénala tú.';
			} catch (e) {
				if (mine === turn) looking = book ? (e as Error).message : `${(e as Error).message}. Rellénala tú.`;
			}
		}, 350);
	}
	const plain = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
	function dress(b: Book) {
		if (!draft) return;
		if (typed || !draft.title.trim()) {
			// Si solo cambian las mayúsculas o las tildes, se queda como lo has escrito
			if (plain(b.title) !== plain(draft.title)) draft.title = b.title;
			draft.author = b.author ?? '';
		} else draft.author ||= b.author ?? '';
		draft.poster = b.poster;
		draft.photo = undefined;
		void count();
	}
	async function count() {
		const d = draft;
		if (!d || (d.pages && !auto)) return;
		const { title, author, poster = '' } = d;
		const r = await api<{ pages: number | null }>(`/api/ocio/paginas?${new URLSearchParams({ t: title, a: author, p: poster })}`).catch(() => null);
		// Mientras tanto has cambiado de libro o de portada, o las has escrito tú
		if (!r?.pages || draft !== d || d.title !== title || d.poster !== poster || (d.pages && !auto) || (d.page ?? 0) > r.pages) return;
		d.pages = r.pages;
		auto = true;
	}
	let file: HTMLInputElement | undefined = $state();
	async function pickPhoto(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const f = input.files?.[0];
		input.value = '';
		if (!f) return;
		try {
			const small = await shrink(f, 600);
			const url = await new Promise<string>((ok, no) => {
				const r = new FileReader();
				r.onload = () => ok(r.result as string);
				r.onerror = () => no(new Error('No he podido abrir esa foto'));
				r.readAsDataURL(small);
			});
			if (!draft) return;
			draft.photo = { file: f, url };
			stop();
		} catch (err) {
			ui.error(err);
		}
	}
	function undress() {
		draft!.poster = '';
		draft!.photo = undefined;
	}
	function choose(f: Film) {
		if (!draft) return;
		draft.kind = f.kind;
		draft.title = f.title;
		draft.author = f.author ?? '';
		draft.minutes = f.minutes;
		draft.poster = f.poster ?? undefined;
		stop();
	}
	// Peli o serie: se busca a la vez y al elegir se pone sola. Esto es para cambiarlo a mano.
	const kind = (k: Media['kind']) => {
		if (draft!.kind === k) return;
		draft!.kind = k;
		draft!.poster = undefined;
	};

	function add(k: Media['kind']) {
		draft = { id: null, kind: k, title: '', author: '', pages: null, minutes: null, page: null, status: 'pending', rating: null, finished_on: todayISO() };
		typed = sure = auto = false;
		dialog?.showModal();
	}
	function edit(m: Media, status = m.status) {
		draft = { id: m.id, kind: m.kind, title: m.title, author: m.author ?? '', pages: m.pages, minutes: m.minutes, page: m.page || null, status, rating: m.rating, finished_on: m.finished_on ?? todayISO(), poster: (m.kind === 'libro' ? m.poster : m.poster || null) ?? undefined };
		typed = sure = auto = false;
		dialog?.showModal();
	}
	const finish = (m: Media) => edit(m, 'done');
	async function save(e: SubmitEvent) {
		e.preventDefault();
		const d = draft;
		if (!d) return;
		const { id, photo, ...rest } = d;
		const ok = await run(
			async () => {
				if (id) await api(`/api/ocio/${id}`, { method: 'PATCH', body: rest });
				// Si falla la foto, el libro ya está: al volver a guardar se cambia, no se repite
				else d.id = (await api<{ id: number }>('/api/ocio', { body: rest })).id;
				if (photo) await uploadPhoto(`/api/ocio/${d.id}/portada`, photo.file, 900);
			},
			id ? 'Guardado' : 'Añadido'
		);
		if (!ok) return;
		dialog?.close();
		void posters();
	}
	async function remove() {
		if (!draft?.id) return;
		if (!sure) return void (sure = true);
		if (await run(() => api(`/api/ocio/${draft!.id}`, { method: 'DELETE' }), 'Borrado')) dialog?.close();
	}

	// Caben cuatro; el resto, y los de otros años, al pedirlos
	let all = $state({ libro: false, peli: false });
	// Si no hay peli para esta noche, la serie que estás viendo
	const show = $derived(film ? undefined : data.screen.pending.find((m) => m.status === 'current'));
</script>

<svelte:head><title>Libros y pelis · dash.</title></svelte:head>

{#snippet row(m: Media)}
	<button class="li" onclick={() => edit(m)}>
		{#if m.poster}<Cover title={m.title} poster={m.poster} thumb />{/if}
		<span class="col"><b translate="no">{m.title}</b><span class="small muted">{m.kind === 'libro' ? 'Terminado' : m.kind === 'serie' ? 'Serie, vista' : 'Vista'} el {longDate(m.finished_on!).split(', ').at(-1)}</span></span>
		{#if m.rating !== null}<span class="serif rate" aria-label="Nota: {m.rating}">{m.rating}</span>{/if}
	</button>
{/snippet}

{#snippet lists(k: 'libro' | 'peli', pending: Media[], done: Media[])}
	{@const thisYear = done.filter((m) => m.finished_on!.startsWith(data.year))}
	{@const listed = all[k] ? done : thisYear.slice(0, 4)}
	<section class="card">
		<div class="card-head">
			<h2 class="t">Pendientes</h2>
			<button class="btn btn-soft" onclick={() => add(k)}><Icon name="plus" size={16} stroke={2.2} />{k === 'libro' ? 'Añadir libro' : 'Añadir peli o serie'}</button>
		</div>
		{#if pending.length}
			<div class="shelf">
				{#each pending as m (m.id)}
					<button class="item" onclick={() => edit(m)} aria-label={[m.title, size(m)].filter(Boolean).join(', ')}><Cover title={m.title} author={m.author} poster={m.poster} /><span class="small muted">{size(m)}</span></button>
				{/each}
			</div>
		{:else}
			<p class="muted nope">{k === 'libro' ? 'Nada pendiente. También se lo puedes decir a TARS: «apunta Dune en mis libros».' : 'Nada pendiente. También se lo puedes decir a TARS: «apunta Matrix en mis pelis».'}</p>
		{/if}
	</section>

	<section class="card">
		<h2 class="t">{k === 'libro' ? 'Terminados' : 'Vistas'} en {data.year}</h2>
		<div class="list">
			{#each listed as m (m.id)}{@render row(m)}{:else}<p class="muted nope">{k === 'libro' ? 'Aún ninguno. Sin prisa: lo que cuenta es leer un rato cada día.' : 'Aún ninguna.'}</p>{/each}
		</div>
		{#if listed.length < done.length}<button class="btn btn-sm btn-soft" onclick={() => (all[k] = true)}>Ver todo</button>{/if}
	</section>
{/snippet}

<div class="seg pick" role="group" aria-label="Qué enseñar">
	<button aria-pressed={side === 'libros'} onclick={() => (side = 'libros')}>Libros</button>
	<button aria-pressed={side === 'pantalla'} onclick={() => (side = 'pantalla')}>Pelis y series</button>
</div>

<div class="sides">
	<div class="side" class:off={side !== 'libros'}>
		<h2 class="serif name">Libros</h2>
		<section class="card-hero hero" class:none={!book} aria-label="Leyendo">
			{#if book}
				<button class="cov" onclick={() => edit(book)} aria-label="Editar {book.title}"><Cover title={book.title} author={book.author} poster={book.poster} /></button>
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
		{@render lists('libro', data.books.pending, data.books.done)}
	</div>
	<div class="side" class:off={side !== 'pantalla'}>
		<h2 class="serif name">Pelis y series</h2>
		<section class="card-hero hero" class:none={!film && !show} aria-label="Para esta noche">
			{#if film}
				<button class="cov" onclick={() => edit(data.screen.pending.find((m) => m.id === film.id)!)} aria-label="Editar {film.title}"><Cover title={film.title} author={film.author} poster={film.poster} /></button>
				<div class="about">
					<span class="lbl">Para esta noche</span>
					<h2 class="serif" translate="no">{film.title}</h2>
					<p>{why}</p>
				</div>
				<div class="act">
					<div class="btns">
						<button class="btn hb" onclick={() => finish(data.screen.pending.find((m) => m.id === film.id)!)} disabled={busy}>Ya la he visto</button>
						{#if films.length > 1}<button class="btn hb" onclick={() => n++}>Otra</button>{/if}
					</div>
					{#if film.slot && data.tonight?.calendar}<button class="btn btn-accent" onclick={watch} disabled={busy}><Icon name="film" size={16} />Verla hoy</button>{/if}
				</div>
			{:else if show}
				<button class="cov" onclick={() => edit(show)} aria-label="Editar {show.title}"><Cover title={show.title} author={show.author} poster={show.poster} /></button>
				<div class="about">
					<span class="lbl">Viendo</span>
					<h2 class="serif" translate="no">{show.title}</h2>
				</div>
				<div class="act"><span></span><button class="btn hb" onclick={() => finish(show)} disabled={busy}>Ya la he visto</button></div>
			{:else}
				<div class="about">
					<span class="lbl">Para esta noche</span>
					<h2 class="serif">¿Qué quieres ver?</h2>
					<p>Apunta las que te recomienden. Aquí te propondré una que quepa en tu noche.</p>
				</div>
			{/if}
		</section>
		{@render lists('peli', data.screen.pending, data.screen.done)}
	</div>
</div>

<footer class="credits">
	<!-- Lo piden las condiciones de TMDB: su logo y este aviso, en unos créditos -->
	{#if data.tmdb}<a href="https://www.themoviedb.org" target="_blank" rel="noopener noreferrer"><img src="/tmdb.svg" alt="TMDB" width="50" height="36" /></a>{/if}
	<p class="small muted">{#if data.tmdb}<span>Créditos: los datos de las pelis y las series son de TMDB. Este producto usa la API de TMDB, pero no está avalado ni certificado por TMDB.</span>{/if} <span>Las portadas de los libros son de Apple Books y Open Library.</span></p>
</footer>

<dialog class="dlg" bind:this={dialog} onclose={() => ((draft = null), stop())} aria-labelledby="oc-t">
	{#if draft}
		<form onsubmit={save}>
			<div class="card-head">
				<h2 id="oc-t">{draft.id ? (draft.status === 'done' ? '¿Qué te ha parecido?' : 'Cambiar') : draft.kind === 'libro' ? 'Añadir libro' : 'Añadir peli o serie'}</h2>
				<button type="button" class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={18} /></button>
			</div>
			{#snippet name()}<label class="field"><span class="label">Título</span><input class="input" bind:value={draft!.title} oninput={retitle} required maxlength="160" autocomplete="off" /></label>{/snippet}
			{#if draft.kind === 'libro'}
				<div class="book">
					<Cover title={draft.title.trim() || 'Tu libro'} author={draft.author} poster={draft.poster} photo={draft.photo?.url} />
					<div class="fields">
						{@render name()}
						<label class="field"><span class="label">Páginas</span><input class="input mono" type="number" min="1" inputmode="numeric" bind:value={draft.pages} oninput={() => (auto = false)} />{#if auto}<span class="small muted">Aproximadas: cámbialas si tu edición tiene otras.</span>{/if}</label>
					</div>
				</div>
				{#if covers.length}
					<div class="covers" role="group" aria-label="Portadas encontradas">
						{#each covers as b (b.poster)}
							<button type="button" aria-pressed={!draft.photo && draft.poster === b.poster} aria-label={[b.title, b.author].filter(Boolean).join(', ')} onclick={() => dress(b)}><Cover title={b.title} author={b.author} poster={b.poster} small /><span class="cap" translate="no">{b.title}</span><span class="cap muted" translate="no">{b.author ?? ''}</span></button>
						{/each}
					</div>
				{:else if looking}<span class="small muted" role="status">{looking}</span>{/if}
				<div class="btns">
					{#if !covers.length && draft.title.trim().length > 1}<button type="button" class="btn btn-sm btn-soft" onclick={look}><Icon name="search" size={15} />Buscar portada</button>{/if}
					<button type="button" class="btn btn-sm btn-soft" onclick={() => file?.click()}><Icon name="image" size={15} />Usar una foto</button>
					{#if draft.photo || draft.poster}<button type="button" class="btn btn-sm btn-ghost" onclick={undress}>Quitar portada</button>{/if}
				</div>
				<input class="sr-only" type="file" accept="image/*" bind:this={file} onchange={pickPhoto} tabindex="-1" aria-label="Elegir foto" />
			{:else}
				<div class="seg" role="group" aria-label="Qué es">
					<button type="button" aria-pressed={draft.kind === 'peli'} onclick={() => kind('peli')}>Peli</button>
					<button type="button" aria-pressed={draft.kind === 'serie'} onclick={() => kind('serie')}>Serie</button>
				</div>
				{@render name()}
				{#if found.length}
					<div class="found" role="group" aria-label="Pelis y series encontradas">
						{#each found as f (f.kind + f.id)}
							<button type="button" onclick={() => choose(f)}><Cover title={f.title} poster={f.poster} thumb /><span class="col"><b translate="no">{f.title}{f.year ? ` (${f.year})` : ''}</b><span class="small muted" translate="no">{[f.author, f.minutes && formatDuration(f.minutes)].filter(Boolean).join(' · ')}</span>{#if f.kind === 'serie'}<span class="small muted">Serie</span>{/if}</span></button>
						{/each}
					</div>
				{:else if looking}<span class="small muted" role="status">{looking}</span>{/if}
				<div class="pair" class:one={draft.kind === 'serie'}>
					<label class="field"><span class="label">{draft.kind === 'serie' ? 'Quién la creó, si quieres' : 'Director'}</span><input class="input" bind:value={draft.author} oninput={() => (draft!.poster = undefined)} maxlength="120" /></label>
					{#if draft.kind === 'peli'}<label class="field"><span class="label">Minutos</span><input class="input mono" type="number" min="1" inputmode="numeric" bind:value={draft.minutes} /></label>{/if}
				</div>
			{/if}
			{#if draft.id}
				<div class="field">
					<span class="label">Cómo va</span>
					<div class="seg" role="group" aria-label="Cómo va">
						<button type="button" aria-pressed={draft.status === 'pending'} onclick={() => (draft!.status = 'pending')}>Pendiente</button>
						{#if draft.kind !== 'peli'}<button type="button" aria-pressed={draft.status === 'current'} onclick={() => (draft!.status = 'current')}>{draft.kind === 'libro' ? 'Leyendo' : 'Viendo'}</button>{/if}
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
				{#if draft.id && draft.kind !== 'peli' && draft.status === 'pending'}<button type="button" class="btn btn-soft" disabled={busy} onclick={async () => (await patch(draft!.id!, { status: 'current' }, draft!.kind === 'libro' ? 'A leer' : 'A verla')) && dialog?.close()}>Empezar</button>{/if}
				<button class="btn btn-dark" disabled={busy}>{draft.id ? 'Guardar' : 'Añadir'}</button>
			</div>
		</form>
	{/if}
</dialog>

<style>
	/* Las filas van a la par en las dos columnas */
	.sides {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px;
	}
	.side {
		display: grid;
		grid-row: span 4;
		grid-template-rows: subgrid;
		grid-template-columns: minmax(0, 1fr);
		row-gap: 20px;
	}
	.name {
		margin: 4px 0 -6px;
		font-size: 32px;
		line-height: 1;
	}
	.pick {
		display: none;
	}
	.hero {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		gap: 24px;
		align-items: center;
		padding: 28px;
	}
	.hero.none {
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
		font-size: 42px;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	.hero p,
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
		grid-template-columns: repeat(4, minmax(0, 1fr));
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
	.book {
		display: grid;
		grid-template-columns: 112px minmax(0, 1fr);
		gap: 18px;
		align-items: center;
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 12px;
		min-width: 0;
	}
	/* Sangra hasta el borde del diálogo: se ve que sigue hacia el lado */
	.covers {
		display: flex;
		gap: 12px;
		margin: 0 -24px;
		padding: 4px 24px 8px;
		overflow-x: auto;
		scroll-padding: 0 24px;
	}
	.covers button {
		flex: none;
		width: 84px;
		display: flex;
		flex-direction: column;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
	}
	.covers button[aria-pressed='true'] :global(.cover) {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	.cap {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-size: 12px;
		line-height: 1.4;
	}
	.covers button > :global(.cover) {
		margin-bottom: 8px;
	}
	.pair {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 110px;
		gap: 12px;
	}
	.pair.one {
		grid-template-columns: minmax(0, 1fr);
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
		.pick {
			display: flex;
		}
		.pick button {
			flex: 1;
		}
		.name,
		.off {
			display: none;
		}
		.sides {
			grid-template-columns: minmax(0, 1fr);
		}
		.side:not(.off) {
			grid-template-rows: none;
			row-gap: 16px;
		}
		.hero {
			grid-template-columns: 104px minmax(0, 1fr);
			gap: 18px;
			padding: 24px 20px;
		}
		.about h2 {
			font-size: 40px;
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
