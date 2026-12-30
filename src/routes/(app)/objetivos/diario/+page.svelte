<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
	import Icon from '#lib/components/Icon.svelte';
	import YearScores from '#lib/components/objetivos/YearScores.svelte';
	import { uploadPhoto } from '#lib/photo.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { longDate } from '#lib/time.ts';
	import type { DiaryView } from '#lib/server/diario.ts';

	let { data } = $props();

	// Todo lo del diario vive aquí mientras está abierto; al cerrar se borra de la página
	let view = $state<DiaryView | null>(null);
	let date = $state('');
	let text = $state('');
	let score = $state<number | null>(null);
	let saved = $state({ text: '', score: null as number | null });
	let month = $state('');
	let busy = $state(false);
	let message = $state('');
	// En un dispositivo sin tu passkey (p. ej. la app del Mac sin Bitwarden) solo sale un QR: se ofrece añadir una
	let noPasskey = $state(false);
	let sure = $state(false);
	let photo = $state<string | null>(null);

	const entry = $derived(view && (view.entries.find((e) => e.date === date) ?? (view.current?.date === date ? view.current : null)));
	const dirty = $derived(!!view && (text.trim() !== saved.text || score !== saved.score));
	/** Lo escrito y sin guardar si se cerró a medias: vuelve al abrir */
	let draft: { date: string; text: string; score: number | null } | null = null;

	class Locked extends Error {}
	async function call<T>(method: string, path = '', body?: unknown, keepalive = false): Promise<T> {
		const res = await fetch(`/api/diario${path}`, { method, keepalive, headers: method === 'GET' ? undefined : { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
		if (res.status === 401) location.href = '/login';
		const d = await res.json().catch(() => null);
		if (res.status === 423) throw new Locked('El diario está cerrado');
		if (!res.ok) throw new Error((d as { message?: string } | null)?.message ?? `Error ${res.status}`);
		return d as T;
	}

	// ---- Abrir y cerrar
	async function unlock() {
		busy = true;
		message = '';
		noPasskey = false;
		try {
			if (!data.demo) {
				const optionsJSON = await call('POST', '/abrir');
				const response = await startAuthentication({ optionsJSON: optionsJSON as never });
				await call('PUT', '/abrir', { response });
			}
			await load();
			const d = draft;
			if (d) {
				select(d.date);
				text = d.text;
				score = d.score;
				draft = null;
			}
			touch();
		} catch (e) {
			noPasskey = (e as Error)?.name === 'NotAllowedError';
			message = noPasskey ? 'Cancelado o tiempo agotado. Vuelve a intentarlo.' : ((e as Error)?.message ?? 'Algo ha fallado.');
		} finally {
			busy = false;
		}
	}
	/** Guarda lo que haya a medias y cierra. keepalive: la página se puede estar yendo. */
	async function lock(tell = true) {
		if (!view) return;
		const d = dirty ? { date, text: text.trim(), score } : null;
		const blank = d && !d.text && d.score === null;
		view = null;
		text = '';
		score = null;
		saved = { text: '', score: null };
		photo = null;
		clearTimeout(timer);
		if (data.demo) return;
		try {
			if (d && !blank) await call('PUT', `/${d.date}`, { text: d.text, score: d.score }, true);
			if (d && !blank && tell) ui.toast('Guardado y cerrado');
		} catch {
			// Se queda en la memoria de la página: al volver a abrir, sigue ahí
			draft = d;
		}
		await call('DELETE', '/abrir', {}, true).catch(() => {});
	}

	// Cinco minutos sin tocar nada y se cierra; mientras escribes, el servidor también lo sabe
	const IDLE = 5 * 60_000 - 10_000;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let told = 0;
	function touch() {
		if (!view) return;
		clearTimeout(timer);
		timer = setTimeout(() => lock(), IDLE);
		if (Date.now() - told > 60_000 && !data.demo) {
			told = Date.now();
			call('POST').catch((e) => e instanceof Locked && expired());
		}
	}
	function expired() {
		if (dirty) draft = { date, text: text.trim(), score };
		view = null;
		text = '';
		message = draft ? 'Se ha cerrado, pero lo que escribías sigue aquí: ábrelo y guárdalo.' : '';
	}

	// Al salir de la página o de la app. Elegir una foto también saca de la app un momento: ese no cuenta.
	let picking = false;
	beforeNavigate(() => void lock());
	onMount(() => {
		const hide = () => {
			if (document.visibilityState === 'hidden' && !picking) void lock(false);
		};
		const leave = () => void lock(false);
		document.addEventListener('visibilitychange', hide);
		window.addEventListener('pagehide', leave);
		return () => {
			document.removeEventListener('visibilitychange', hide);
			window.removeEventListener('pagehide', leave);
			clearTimeout(timer);
		};
	});

	// ---- Leer y escribir
	async function load(year = view?.year) {
		const v = await call<DiaryView>('GET', year ? `?year=${year}` : '');
		view = v;
		if (!date || !month) select(v.today);
		else if (!dirty) select(date, false);
	}
	function select(d: string, move = true) {
		date = d;
		const e = view?.entries.find((x) => x.date === d) ?? (view?.current?.date === d ? view.current : null);
		text = e?.text ?? '';
		score = e?.score ?? null;
		saved = { text, score };
		sure = false;
		if (move) month = d.slice(0, 7);
	}
	async function act(fn: () => Promise<unknown>, done?: string) {
		busy = true;
		try {
			await fn();
			if (done) ui.toast(done);
			return true;
		} catch (e) {
			if (e instanceof Locked) expired();
			else ui.error(e);
			return false;
		} finally {
			busy = false;
			touch();
		}
	}
	const store = async () => {
		await call('PUT', `/${date}`, { text: text.trim(), score });
		saved = { text: text.trim(), score };
	};
	const save = () => act(async () => (await store(), await load()), 'Guardado');
	let box: HTMLElement | undefined = $state();
	async function pick(d: string) {
		if (d === date) return;
		const blank = !text.trim() && score === null;
		if (dirty && !blank && !(await act(store))) return;
		if (dirty) await act(() => load());
		select(d);
		box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
	}
	async function remove() {
		if (!sure) return void (sure = true);
		await act(async () => {
			await call('DELETE', `/${date}`);
			saved = { text: text.trim(), score };
			await load();
			select(date);
		}, 'Día borrado');
	}

	let file: HTMLInputElement | undefined = $state();
	function choose() {
		picking = true;
		file?.click();
		// Si cierras el selector sin elegir, algunos navegadores no avisan
		window.addEventListener('focus', () => setTimeout(() => (picking = false), 1500), { once: true });
	}
	async function upload() {
		const f = file?.files?.[0];
		picking = false;
		if (!f) return;
		await act(async () => {
			if (dirty && (text.trim() || score !== null)) await store();
			await uploadPhoto(`/api/diario/${date}/foto`, f);
			await load();
		}, 'Foto guardada');
		if (file) file.value = '';
	}
	const dropPhoto = (id: string) => act(async () => (await call('DELETE', `/foto/${id}`), (photo = null), await load()), 'Foto borrada');
	let dropSure = $state(false);

	// ---- El mes que se ve abajo
	const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
	const monthName = (m: string) => cap(new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', month: 'long' }).format(new Date(`${m}-15T12:00:00Z`)));
	const list = $derived(view?.entries.filter((e) => e.date.startsWith(month)) ?? []);
	const shift = (n: number) => {
		const d = new Date(`${month}-15T12:00:00Z`);
		d.setUTCMonth(d.getUTCMonth() + n);
		return d.toISOString().slice(0, 7);
	};
	async function go(n: number) {
		const m = shift(n);
		if (Number(m.slice(0, 4)) !== view?.year && !(await act(() => load(Number(m.slice(0, 4)))))) return;
		month = m;
		touch();
	}
	async function goYear(n: number) {
		const y = view!.year + n;
		if (await act(() => load(y))) month = y === Number(view!.today.slice(0, 4)) ? view!.today.slice(0, 7) : `${y}-12`;
	}
	const dayLabel = $derived(!view ? '' : date === view.today ? `Hoy, ${longDate(date).replace(',', '')}` : cap(longDate(date).replace(',', '')));
	// Sin día anterior a la vista, la referencia es la nota de ayer
	const prev = $derived.by(() => {
		if (!view) return null;
		if (date === view.today) return view.yesterday;
		const d = new Date(`${date}T12:00:00Z`);
		d.setUTCDate(d.getUTCDate() - 1);
		return view.entries.find((e) => e.date === d.toISOString().slice(0, 10))?.score ?? null;
	});
	const scored = $derived(view?.entries.filter((e) => e.score !== null) ?? []);
	const mean = $derived(scored.length ? (scored.reduce((s, e) => s + e.score!, 0) / scored.length).toLocaleString('es-ES', { maximumFractionDigits: 1 }) : '');
</script>

<svelte:head><title>Diario · dash.</title></svelte:head>
<svelte:window onpointerdown={touch} onkeydown={touch} />

{#snippet photos(ids: string[])}
	{#if ids.length}
		<div class="photos">
			{#each ids as id (id)}<button onclick={() => ((photo = id), (dropSure = false))} aria-label="Ver foto"><img src="/api/diario/foto/{id}" alt="" loading="lazy" /></button>{/each}
		</div>
	{/if}
{/snippet}

{#if !view}
	<section class="card-hero gate">
		<span class="mark"><Icon name="fingerprint" size={36} stroke={1.6} /></span>
		<h2 class="serif">Tu diario está cerrado</h2>
		{#if !data.ready}
			<p>Para cifrarlo falta <code>ENCRYPTION_KEY</code> en el <code>.env</code>. Genera una con <code>openssl rand -hex 32</code>, guárdala también en tu gestor de contraseñas y reinicia.</p>
		{:else if !data.passkey}
			<p>Solo se abre con una passkey y aún no tienes ninguna.</p>
			<a class="btn btn-accent" href="/ajustes/passkeys">Añadir una passkey</a>
		{:else}
			<p>Ábrelo con tu passkey, aunque ya hayas entrado en el dashboard.</p>
			<button class="btn btn-accent" onclick={unlock} disabled={busy}>{busy ? 'Esperando…' : 'Abrir con passkey'}</button>
			{#if message}<span class="bad" role="alert">{message}</span>{/if}
			{#if noPasskey}<span class="lbl other">¿Solo te sale un código QR? Aquí no está tu passkey: <a href="/ajustes/passkeys">añade una para este dispositivo</a> y vale para el diario.</span>{/if}
			<span class="lbl">Se cierra solo al salir o a los 5 minutos sin usarlo.</span>
		{/if}
	</section>
{:else}
	<div class="two" class:one={!view.back}>
		<section class="card-hero write" bind:this={box} aria-label="Escribir">
			<div class="bar">
				<label class="lbl" for="dia">{dayLabel}</label>
				<div class="btns">
					{#if date !== view.today}<button class="btn btn-sm hb" onclick={() => pick(view!.today)}>Hoy</button>{/if}
					<button class="btn btn-sm hb" onclick={() => lock()}><Icon name="lock" size={15} />Cerrar</button>
				</div>
			</div>
			<textarea id="dia" class="serif" class:long={text.length > 240} rows="3" maxlength="20000" placeholder="Una frase, o lo que pida el día." bind:value={text} oninput={touch}></textarea>
			{@render photos(entry?.photos ?? [])}
			<div class="note">
				<span class="lbl">Del 0 al 10, si quieres{#if prev !== null}<span>{date === view.today ? '. Ayer le diste un ' : '. Al día anterior le diste un '}<b>{prev}</b></span>{/if}</span>
				<div class="marks" role="group" aria-label="Nota del día">
					{#each Array.from({ length: 11 }, (_, i) => i) as i (i)}<button aria-pressed={score === i} class:prev={prev === i} onclick={() => (score = score === i ? null : i)}>{i}</button>{/each}
				</div>
			</div>
			<div class="btns">
				<button class="btn btn-accent" onclick={save} disabled={busy || !dirty}>{dirty || !entry ? 'Guardar' : 'Guardado'}</button>
				<button class="btn hb" onclick={choose} disabled={busy}><Icon name="image" size={16} />Foto o página del cuaderno</button>
				{#if entry}<button class="btn hb del" onclick={remove} disabled={busy}>{sure ? '¿Seguro? Borrar el día' : 'Borrar'}</button>{/if}
			</div>
		</section>
		{#if view.back}
			{@const b = view.back}
			<section class="card back" aria-label="Recuerdo">
				<span class="small muted">{b.label === 'year' ? 'Hace un año' : 'Hace un mes'}, {longDate(b.date).replace(',', '')}{b.entry.score !== null ? `. Le diste un ${b.entry.score}.` : ''}</span>
				{#if b.entry.text}<p class="serif" translate="no">{b.entry.text}</p>{:else}<p class="muted">Ese día solo pusiste la nota.</p>{/if}
				{@render photos(b.entry.photos)}
			</section>
		{/if}
	</div>

	<section class="card-hero yearbox" aria-label="Tu {view.year}">
		<div class="bar">
			<h2>Tu {view.year}</h2>
			<div class="btns">
				{#if scored.length > 1}<span class="lbl">Media: {mean}</span>{/if}
				{#if view.year > view.firstYear}<button class="btn btn-icon hb" onclick={() => goYear(-1)} aria-label="Año anterior" disabled={busy}><Icon name="back" size={16} /></button>{/if}
				{#if view.year < Number(view.today.slice(0, 4))}<button class="btn btn-icon hb" onclick={() => goYear(1)} aria-label="Año siguiente" disabled={busy}><Icon name="next" size={16} /></button>{/if}
			</div>
		</div>
		<YearScores year={view.year} today={view.today} entries={view.entries} selected={date} onpick={pick} />
		<div class="legend" aria-hidden="true"><span>0</span><i style:background="#5a5b63"></i><i style:background="#8f8e88"></i><i class="c3"></i><i class="c4"></i><i class="c5"></i><span>10</span><i class="w"></i><span>Sin nota</span></div>
	</section>

	<section class="card">
		<div class="card-head">
			<div>
				<h2>{monthName(month)}{month.slice(0, 4) === view.today.slice(0, 4) ? '' : ` de ${month.slice(0, 4)}`}</h2>
				<span class="small muted">{list.length} {list.length === 1 ? 'día escrito' : 'días escritos'}</span>
			</div>
			<div class="btns">
				<button class="btn btn-icon btn-soft" onclick={() => go(-1)} disabled={busy || month <= `${view.firstYear}-01`} aria-label="Mes anterior"><Icon name="back" size={16} /></button>
				<button class="btn btn-icon btn-soft" onclick={() => go(1)} disabled={busy || month >= view.today.slice(0, 7)} aria-label="Mes siguiente"><Icon name="next" size={16} /></button>
			</div>
		</div>
		{#each list as e (e.date)}
			<article class="ent">
				<button class="when small muted" onclick={() => pick(e.date)} aria-label="Cambiar el {longDate(e.date)}">{longDate(e.date).split(',')[0]} {Number(e.date.slice(8))}{#if e.score !== null}<b class="serif">{e.score}</b>{/if}</button>
				<div>
					{#if e.text}<p class:big={e.text.length > 140} class:serif={e.text.length > 140} translate="no">{e.text}</p>{/if}
					{@render photos(e.photos)}
				</div>
			</article>
		{:else}
			<p class="muted none">Nada escrito este mes.</p>
		{/each}
	</section>
{/if}

<input class="sr-only" type="file" accept="image/*" bind:this={file} onchange={upload} oncancel={() => (picking = false)} tabindex="-1" aria-label="Elegir foto" />

{#if view && photo}
	<div class="view" role="dialog" aria-modal="true" aria-label="Foto">
		<img src="/api/diario/foto/{photo}" alt="Página o foto del diario" />
		<div class="btns">
			<button class="btn hb" onclick={() => (dropSure ? dropPhoto(photo!) : (dropSure = true))} disabled={busy}>{dropSure ? '¿Seguro? Borrar foto' : 'Borrar foto'}</button>
			<button class="btn btn-accent" onclick={() => (photo = null)}>Cerrar</button>
		</div>
	</div>
{/if}

<style>
	.other a {
		color: var(--hero-ink);
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.gate {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 18px;
		min-height: 560px;
		text-align: center;
	}
	.mark {
		width: 76px;
		height: 76px;
		border-radius: 24px;
		background: var(--hero-chip);
		display: grid;
		place-items: center;
		color: var(--accent);
	}
	.gate h2 {
		margin: 0;
		font-size: 46px;
		font-weight: 400;
		line-height: 1;
	}
	.gate p {
		margin: 0;
		max-width: 40ch;
		color: var(--hero-text);
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.9em;
	}
	.bad {
		color: #ffb4a2;
	}
	.lbl {
		font-size: 13px;
		color: var(--hero-muted);
	}
	.two {
		display: grid;
		grid-template-columns: minmax(0, 1.45fr) minmax(0, 1fr);
		gap: 20px;
	}
	.two.one {
		grid-template-columns: minmax(0, 1fr);
	}
	.write {
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding: 36px 40px;
		scroll-margin-top: 16px;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.btns {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 10px;
	}
	.hb {
		background: var(--hero-chip);
		border-color: transparent;
		color: var(--hero-ink);
	}
	.del {
		margin-left: auto;
	}
	textarea {
		display: block;
		width: 100%;
		min-height: 118px;
		max-height: 60vh;
		field-sizing: content;
		padding: 0;
		border: 0;
		background: none;
		color: var(--hero-ink);
		font-size: 30px;
		line-height: 1.3;
		letter-spacing: -0.01em;
		resize: none;
	}
	textarea.long {
		font-size: 24px;
	}
	textarea:focus-visible {
		outline: none;
	}
	textarea::placeholder {
		color: var(--hero-muted);
	}
	.note {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: auto;
	}
	.note b {
		color: var(--hero-ink);
	}
	.marks {
		display: grid;
		grid-template-columns: repeat(11, minmax(0, 1fr));
		gap: 5px;
	}
	.marks button {
		height: 44px;
		padding: 0;
		border: 0;
		border-radius: 11px;
		background: var(--hero-chip);
		color: var(--hero-ink);
		font-size: 15px;
		font-variant-numeric: tabular-nums;
	}
	.marks .prev {
		box-shadow: inset 0 0 0 1.5px var(--hero-muted);
	}
	.marks button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.back {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.back p {
		margin: 0;
		white-space: pre-line;
	}
	.back .serif {
		font-size: 30px;
		line-height: 1.25;
		max-height: 340px;
		overflow: auto;
	}
	h2 {
		margin: 0;
		font-size: 18px;
		font-weight: 600;
	}
	.yearbox {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.legend {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		font-size: 11px;
		color: var(--hero-muted);
	}
	.legend i {
		width: 12px;
		height: 12px;
		border-radius: 3px;
	}
	.c3 {
		background: color-mix(in oklab, var(--accent) 45%, #b5b4ad);
	}
	.c4 {
		background: var(--accent);
	}
	.c5 {
		background: color-mix(in oklab, var(--accent) 35%, #fff);
	}
	.legend .w {
		margin-left: 10px;
		box-shadow: inset 0 0 0 1.5px #77787f;
	}
	.ent {
		display: grid;
		grid-template-columns: 130px minmax(0, 1fr);
		gap: 24px;
		align-items: baseline;
		padding: 20px 0;
		border-top: 1px solid var(--line);
	}
	.ent p {
		margin: 0;
		max-width: 62ch;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.ent .big {
		font-size: 27px;
		line-height: 1.3;
		max-width: 44ch;
		letter-spacing: -0.01em;
	}
	.when {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 10px;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
	}
	.when b {
		font-size: 24px;
		line-height: 1;
		font-weight: 400;
		color: var(--ink);
	}
	.none {
		margin: 0;
	}
	.photos {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.ent p + .photos {
		margin-top: 12px;
	}
	.photos button {
		width: 84px;
		height: 84px;
		padding: 0;
		border: 0;
		border-radius: 14px;
		overflow: hidden;
		background: var(--hero-chip);
	}
	.photos img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.view {
		position: fixed;
		inset: 0;
		z-index: 80;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 16px;
		padding: 16px 16px calc(16px + env(safe-area-inset-bottom));
		background: rgb(14 15 18 / 0.92);
	}
	.view img {
		min-height: 0;
		max-width: 100%;
		object-fit: contain;
		border-radius: 14px;
	}
	@media (max-width: 899px) {
		.two {
			grid-template-columns: minmax(0, 1fr);
			gap: 16px;
		}
		.write,
		.yearbox {
			padding: 24px 20px;
		}
		.gate {
			min-height: 520px;
			padding: 24px 20px;
		}
		.gate h2 {
			font-size: 40px;
		}
		textarea {
			font-size: 26px;
		}
		textarea.long {
			font-size: 21px;
		}
		.marks {
			gap: 3px;
		}
		.marks button {
			border-radius: 9px;
			font-size: 14px;
		}
		.ent {
			grid-template-columns: minmax(0, 1fr);
			gap: 6px;
			padding: 16px 0;
		}
		.when {
			justify-content: flex-start;
		}
		.ent .big {
			font-size: 24px;
		}
		.del {
			margin-left: 0;
		}
	}
</style>
