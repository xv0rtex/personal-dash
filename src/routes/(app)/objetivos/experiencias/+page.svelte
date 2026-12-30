<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import Viajes from '#lib/components/objetivos/Viajes.svelte';
	import type { Widget } from '#lib/server/cache.ts';
	import type { Trip } from '#lib/travel-rules.ts';
	import { api } from '#lib/api.ts';
	import { uploadPhoto } from '#lib/photo.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { daysBetween, longDate } from '#lib/time.ts';
	import type { ExperienceView } from '#lib/server/experiencias.ts';

	let { data } = $props();

	// Se guarda lo último que llegó: al apuntar algo se recarga la página y el mapa no debe parpadear
	let viajes = $state.raw<Widget<Trip[]> | null>(null);
	$effect(() => {
		const p = data.viajes;
		p.then((v) => {
			if (p === data.viajes) viajes = v;
		});
	});

	const KINDS = ['Plan', 'Viaje', 'Escapada', 'Concierto', 'Comida', 'Deporte', 'Reto'];
	const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
	const withYear = (iso: string) => `${longDate(iso)}${iso.slice(0, 4) === data.today.slice(0, 4) ? '' : ` de ${iso.slice(0, 4)}`}`;
	// «del 8 al 9 de enero de 2027», «del 30 de enero al 2 de febrero»
	const day = (iso: string) => withYear(iso).split(', ').at(-1)!;
	const when = (e: ExperienceView) => {
		if (!e.end_date) return withYear(e.date!);
		const [y, m] = [e.date!.slice(0, 4), e.date!.slice(0, 7)];
		const from = e.end_date.startsWith(m) ? String(Number(e.date!.slice(8))) : e.end_date.startsWith(y) ? longDate(e.date!).split(', ').at(-1)! : day(e.date!);
		return `del ${from} al ${day(e.end_date)}`;
	};
	const away = (e: ExperienceView) => {
		const n = daysBetween(data.today, e.date!);
		return n > 1 ? `La próxima, en ${n} días` : n === 1 ? 'La próxima, mañana' : n === 0 ? 'Es hoy' : 'Estás en ella';
	};
	const next = $derived(data.upcoming[0]);

	let busy = $state(false);
	/** Devuelve lo que contesta el servidor, o null si ha fallado */
	async function run<T extends { warning?: string | null }>(call: () => Promise<T>, done?: string): Promise<T | null> {
		busy = true;
		try {
			const r = await call();
			await invalidateAll();
			if (r?.warning) ui.toast(r.warning);
			else if (done) ui.toast(done);
			return r ?? ({} as T);
		} catch (e) {
			ui.error(e);
			return null;
		} finally {
			busy = false;
		}
	}

	type Draft = { id: number | null; title: string; note: string; kind: string; date: string; end_date: string; done_on: string; photo: number | null; calendar: boolean };
	let dialog: HTMLDialogElement | undefined = $state();
	let draft = $state<Draft | null>(null);
	let sure = $state(false);
	let dated = $state(false);

	function open(e?: ExperienceView, how: 'edit' | 'date' | 'done' = 'edit') {
		draft = {
			id: e?.id ?? null,
			title: e?.title ?? '',
			note: e?.note ?? '',
			kind: e?.kind ?? '',
			date: e?.date ?? '',
			end_date: e?.end_date ?? '',
			done_on: e?.done_on ?? (how === 'done' ? (e?.date && e.date <= data.today ? (e.end_date && e.end_date <= data.today ? e.end_date : e.date) : data.today) : ''),
			photo: e?.photo ?? null,
			calendar: !!e?.event_id
		};
		dated = how === 'date' || !!e?.date;
		sure = false;
		dialog?.showModal();
	}
	async function save(ev: SubmitEvent) {
		ev.preventDefault();
		const d = draft;
		if (!d) return;
		const body = { title: d.title, note: d.note, kind: d.kind, date: dated ? d.date || null : null, end_date: dated ? d.end_date || null : null, done_on: d.done_on || null };
		const r = await run<{ warning?: string | null }>(() => (d.id ? api(`/api/experiencias/${d.id}`, { method: 'PATCH', body }) : api('/api/experiencias', { body })), body.date && !body.done_on && data.calendar ? 'Guardado, y en tu calendario' : 'Guardado');
		if (r) dialog?.close();
	}
	async function remove() {
		if (!draft?.id) return;
		if (!sure) return void (sure = true);
		if (await run(() => api<{ warning?: null }>(`/api/experiencias/${draft!.id}`, { method: 'DELETE' }), 'Borrada')) dialog?.close();
	}

	// ---- Foto de las hechas
	let file: HTMLInputElement | undefined = $state();
	let photoFor = 0;
	function choose(id: number) {
		photoFor = id;
		file?.click();
	}
	async function upload() {
		const f = file?.files?.[0];
		if (!f) return;
		await run(() => uploadPhoto<{ warning?: null }>(`/api/experiencias/${photoFor}/foto`, f), 'Foto guardada');
		if (file) file.value = '';
	}
</script>

<svelte:head><title>Experiencias · dash.</title></svelte:head>

{#snippet row(e: ExperienceView, ask = false)}
	<div class="li">
		<button class="col" onclick={() => open(e)}><b translate="no">{e.title}</b><span class="small muted">{when(e)}</span></button>
		{#if ask}<button class="btn btn-sm btn-dark" onclick={() => open(e, 'done')}>Hecha</button>{:else if e.kind}<span class="chip">{e.kind}</span>{/if}
	</div>
{/snippet}

<div class="two" class:one={!data.upcoming.length && !data.past.length}>
	<section class="card-hero next" aria-label="La próxima">
		{#if next}
			<div class="col">
				<span class="lbl">{away(next)}</span>
				<h2 class="serif" translate="no">{next.title}</h2>
				<p>{cap(when(next))}{next.event_id ? '. Ya está en tu calendario.' : '.'}{#if next.note}<br /><span translate="no">{next.note}</span>{/if}</p>
			</div>
			<div class="btns">
				{#if next.date! <= data.today}<button class="btn btn-accent" onclick={() => open(next, 'done')}>Hecha</button>{/if}
				<button class="btn hb" onclick={() => open(next)}>Cambiar</button>
			</div>
		{:else}
			<div class="col">
				<span class="lbl">La próxima</span>
				<h2 class="serif">Ponle fecha a una</h2>
				<p>Lo que tiene fecha pasa. Elige una idea de abajo y busca el día.</p>
			</div>
			<div class="btns"><button class="btn btn-accent" onclick={() => open()}><Icon name="plus" size={16} stroke={2.2} />Apuntar una</button></div>
		{/if}
	</section>
	{#if data.upcoming.length || data.past.length}
		<section class="card">
			<h2 class="t">Con fecha</h2>
			<div class="list">
				{#each data.past as e (e.id)}{@render row(e, true)}{/each}
				{#each data.upcoming as e (e.id)}{@render row(e)}{/each}
			</div>
		</section>
	{/if}
</div>

<section class="card">
	<div class="card-head">
		<h2 class="t">Algún día</h2>
		<button class="btn btn-soft" onclick={() => open()}><Icon name="plus" size={16} stroke={2.2} />Añadir</button>
	</div>
	{#if data.someday.length}
		<div class="ideas">
			{#each data.someday as e (e.id)}
				<div class="idea">
					<button class="col" onclick={() => open(e)}><b translate="no">{e.title}</b>{#if e.note}<span class="small muted" translate="no">{e.note}</span>{/if}</button>
					<div class="foot">{#if e.kind}<span class="chip">{e.kind}</span>{:else}<span></span>{/if}<button class="btn btn-soft" onclick={() => open(e, 'date')}><Icon name="calendar" size={16} />Poner fecha</button></div>
				</div>
			{/each}
		</div>
	{:else}
		<p class="muted nope">Lo que te gustaría hacer sin saber cuándo. También se lo puedes decir a TARS: «apunta que quiero ver las Perseidas».</p>
	{/if}
</section>

{#if viajes}
	<Viajes {viajes} />
{:else}
	<section class="card wait" aria-busy="true"><h2 class="t">Viajes</h2><p class="muted nope">Cargando tus viajes…</p></section>
{/if}

{#if data.done.length}
	<section class="card">
		<div class="card-head"><h2 class="t">Hechas</h2><span class="small muted">{data.doneThisYear} en {data.today.slice(0, 4)}</span></div>
		<div class="done">
			{#each data.done as e (e.id)}
				<div class="exp">
					<button class="ph" onclick={() => (e.photo ? open(e) : choose(e.id))} disabled={busy} aria-label="{e.photo ? 'Ver' : 'Poner foto a'} {e.title}">
						{#if e.photo}<img src="/api/experiencias/{e.id}/foto?v={e.photo}" alt="" loading="lazy" />{:else}<Icon name="image" size={22} />Tu foto{/if}
					</button>
					<button class="col" onclick={() => open(e)}><b translate="no">{e.title}</b><span class="small muted">{withYear(e.done_on!)}</span></button>
				</div>
			{/each}
		</div>
	</section>
{/if}

<input class="sr-only" type="file" accept="image/*" bind:this={file} onchange={upload} tabindex="-1" aria-label="Elegir foto" />

<dialog class="dlg" bind:this={dialog} onclose={() => (draft = null)} aria-labelledby="ex-t">
	{#if draft}
		<form onsubmit={save}>
			<div class="card-head">
				<h2 class="t" id="ex-t">{draft.id ? (draft.done_on ? 'Hecha' : 'Cambiar') : 'Algo que quieres hacer'}</h2>
				<button type="button" class="btn btn-icon btn-soft" onclick={() => dialog?.close()} aria-label="Cerrar"><Icon name="close" size={18} /></button>
			</div>
			{#if draft.photo}<img class="big" src="/api/experiencias/{draft.id}/foto?v={draft.photo}" alt="Foto de {draft.title}" />{/if}
			<label class="field"><span class="label">Qué</span><input class="input" bind:value={draft.title} required maxlength="160" /></label>
			<label class="field"><span class="label">Una nota, si hace falta</span><input class="input" bind:value={draft.note} maxlength="500" /></label>
			<div class="kinds" role="group" aria-label="De qué tipo">
				{#each KINDS as k (k)}<button type="button" class="pill" aria-pressed={draft.kind === k} onclick={() => (draft!.kind = draft!.kind === k ? '' : k)}>{k}</button>{/each}
			</div>
			{#if draft.done_on}
				<div class="field"><label class="label" for="ex-h">Cuándo la hiciste</label><DateField id="ex-h" bind:value={draft.done_on} max={data.today} required /></div>
			{:else}
				<div class="seg" role="group" aria-label="Cuándo">
					<button type="button" aria-pressed={!dated} onclick={() => (dated = false)}>Algún día</button>
					<button type="button" aria-pressed={dated} onclick={() => (dated = true)}>Con fecha</button>
				</div>
				{#if dated}
					<div class="pair">
						<div class="field"><label class="label" for="ex-d">Día</label><DateField id="ex-d" bind:value={draft.date} required /></div>
						<div class="field"><label class="label" for="ex-e">Hasta, si son varios</label><DateField id="ex-e" bind:value={draft.end_date} min={draft.date} /></div>
					</div>
					{#if data.calendar}<span class="small muted">{draft.calendar ? 'Se cambia también en tu calendario.' : 'Se apunta también en tu calendario.'}</span>{/if}
				{:else if draft.calendar}
					<span class="small muted">Se quitará de tu calendario.</span>
				{/if}
			{/if}
			<div class="end">
				{#if draft.id}<button type="button" class="btn {sure ? 'btn-danger' : 'btn-ghost'}" onclick={remove} disabled={busy}>{sure ? '¿Seguro? Borrar' : 'Borrar'}</button>{/if}
				{#if draft.done_on && draft.id}<button type="button" class="btn btn-soft" onclick={() => choose(draft!.id!)} disabled={busy}><Icon name="image" size={16} />{draft.photo ? 'Otra foto' : 'Foto'}</button>{/if}
				{#if draft.id && !draft.done_on}<button type="button" class="btn btn-soft" onclick={() => (draft!.done_on = data.today)}>Ya la he hecho</button>{/if}
				<button class="btn btn-dark" disabled={busy}>Guardar</button>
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
	.two.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.next {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 24px;
		padding: 36px 40px;
	}
	.next .col {
		gap: 10px;
	}
	.next h2 {
		margin: 0;
		font-size: 60px;
		line-height: 1;
		overflow-wrap: anywhere;
	}
	.next p {
		margin: 0;
		max-width: 48ch;
		color: var(--hero-text);
	}
	.lbl {
		font-size: 13px;
		color: var(--hero-muted);
	}
	.hb {
		background: var(--hero-chip);
		border-color: transparent;
		color: var(--hero-ink);
	}
	.btns {
		display: flex;
		flex-wrap: wrap;
		gap: 10px;
	}
	.col {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	button.col {
		flex: 1;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
	}
	b {
		font-weight: 500;
	}
	.t {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
	}
	.list {
		margin-top: 14px;
	}
	.li {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 14px 0;
		border-top: 1px solid var(--line);
	}
	.chip {
		flex: none;
		font-size: 12px;
		font-weight: 500;
		background: var(--chip);
		border-radius: 999px;
		padding: 4px 10px;
		white-space: nowrap;
	}
	.nope {
		margin: 0;
	}
	.wait {
		min-height: 480px;
	}
	.wait .t {
		margin-bottom: 14px;
	}
	.ideas {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.idea {
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		gap: 14px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 18px;
	}
	.idea button.col {
		gap: 4px;
	}
	.idea b {
		font-weight: 600;
	}
	.foot {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.done {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 20px;
	}
	.exp {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
	}
	.ph {
		aspect-ratio: 4 / 3;
		width: 100%;
		display: grid;
		place-items: center;
		align-content: center;
		gap: 8px;
		padding: 0;
		border: 1px dashed var(--dash);
		border-radius: 20px;
		background: var(--chip);
		color: var(--muted);
		font-size: 13px;
		overflow: hidden;
	}
	.ph:has(img) {
		border: 0;
	}
	.ph img {
		width: 100%;
		height: 100%;
		object-fit: cover;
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
	.dlg .seg {
		align-self: flex-start;
	}
	.big {
		width: 100%;
		max-height: 50vh;
		object-fit: contain;
		border-radius: 16px;
		background: var(--chip);
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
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
		.next {
			padding: 24px 20px;
		}
		.next h2 {
			font-size: 46px;
		}
		.ideas,
		.done {
			grid-template-columns: minmax(0, 1fr);
		}
		.ph {
			aspect-ratio: 16 / 9;
		}
	}
</style>
