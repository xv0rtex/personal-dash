<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { tick } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { GIFT_STATUS_LABEL, GIFT_STATUSES, OCCASIONS, type Gift, type GiftEvent, type GiftStatus } from '#lib/gifts.ts';

	let { data } = $props();

	// ---- Modo discreto: siempre se abre así (por si alguien mira la pantalla). Fotos tapadas y
	// textos como barras hasta que pasas por encima; «Visible» lo quita solo mientras estás aquí
	let discreet = $state(true);
	const toggleDiscreet = () => (discreet = !discreet);

	// ---- Filtros -------------------------------------------------------------------------
	let who = $state<number | 'all' | 'none'>('all');
	let view = $state<'pending' | GiftStatus>('pending');
	const person = (id: number | null) => data.people.find((p) => p.id === id) ?? null;
	const shown = $derived(
		data.gifts
			.filter((g) => (who === 'all' ? true : who === 'none' ? !g.person_id : g.person_id === who))
			.filter((g) => (view === 'pending' ? g.status === 'idea' || g.status === 'comprado' : g.status === view))
			.sort((a, b) => (a.status === b.status ? b.updated_at - a.updated_at : GIFT_STATUSES.indexOf(a.status) - GIFT_STATUSES.indexOf(b.status)))
	);
	const count = (id: number | 'all' | 'none') =>
		data.gifts.filter((g) => (g.status === 'idea' || g.status === 'comprado') && (id === 'all' ? true : id === 'none' ? !g.person_id : g.person_id === id)).length;
	const selected = $derived(typeof who === 'number' ? person(who) : null);
	const total = $derived(shown.reduce((n, g) => n + (g.price ?? 0), 0));
	const pendingAll = $derived(data.gifts.filter((g) => g.status === 'idea' || g.status === 'comprado'));
	const pendingSum = $derived(pendingAll.reduce((n, g) => n + (g.price ?? 0), 0));
	const initial = (name: string) => name.trim().charAt(0).toUpperCase() || '?';
	const VIEWS: { id: 'pending' | GiftStatus; label: string }[] = [
		{ id: 'pending', label: 'Pendientes' },
		{ id: 'idea', label: 'Ideas' },
		{ id: 'comprado', label: 'Comprados' },
		{ id: 'regalado', label: 'Regalados' },
		{ id: 'descartado', label: 'Descartados' }
	];
	const viewCount = (v: 'pending' | GiftStatus) =>
		data.gifts.filter((g) => (who === 'all' ? true : who === 'none' ? !g.person_id : g.person_id === who)).filter((g) => (v === 'pending' ? g.status === 'idea' || g.status === 'comprado' : g.status === v)).length;

	// ---- Ficha de un regalo (al pulsarlo) ----
	let openId = $state<number | null>(null);
	const opened = $derived(openId == null ? null : (data.gifts.find((g) => g.id === openId) ?? null));
	let detailDlg: HTMLDialogElement | undefined = $state();
	let formDlg: HTMLDialogElement | undefined = $state();
	$effect(() => {
		if (!detailDlg) return;
		if (opened && !detailDlg.open) detailDlg.showModal();
		else if (!opened && detailDlg.open) detailDlg.close();
	});

	const eur = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
	const site = (l: string | null) => {
		try {
			return l ? new URL(l).hostname.replace(/^www\./, '') : '';
		} catch {
			return '';
		}
	};
	const bday = (md: string | null) => {
		if (!md) return '';
		const [m, d] = md.split('-').map(Number);
		return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, m - 1, d));
	};

	// ---- Formulario (nuevo o editar) -------------------------------------------------------
	type Draft = { id: number | null; link: string; title: string; image: string; price: string; person: string; occasion: string; status: GiftStatus; notes: string };
	const empty = (): Draft => ({ id: null, link: '', title: '', image: '', price: '', person: selected?.name ?? '', occasion: '', status: 'idea', notes: '' });
	let draft = $state<Draft | null>(null);
	$effect(() => {
		if (!formDlg) return;
		if (draft && !formDlg.open) formDlg.showModal();
		else if (!draft && formDlg.open) formDlg.close();
	});
	let saving = $state(false);
	let previewing = $state(false);
	let lastPreview = '';

	function openNew() {
		openId = null;
		draft = empty();
		tick().then(() => document.getElementById('g-link')?.focus());
	}
	function edit(g: Gift) {
		openId = null;
		draft = {
			id: g.id,
			link: g.link ?? '',
			title: g.title,
			image: g.image ?? '',
			price: g.price == null ? '' : String(g.price).replace('.', ','),
			person: person(g.person_id)?.name ?? '',
			occasion: g.occasion ?? '',
			status: g.status,
			notes: g.notes ?? ''
		};
		lastPreview = g.link ?? '';
	}

	/** Al pegar un enlace: título, foto y precio de la tienda (sin pisar lo que ya hayas escrito) */
	async function preview() {
		if (!draft) return;
		const url = draft.link.trim();
		if (!url || url === lastPreview || !/\./.test(url)) return;
		lastPreview = url;
		previewing = true;
		try {
			const r = await api<{ title: string | null; image: string | null; price: number | null }>(`/api/gifts/preview?url=${encodeURIComponent(url)}`);
			if (!draft) return;
			if (r.title && !draft.title) draft.title = r.title;
			if (r.image && !draft.image) draft.image = r.image;
			if (r.price != null && !draft.price) draft.price = String(r.price).replace('.', ',');
		} catch {
			/* sin vista previa: se rellena a mano */
		} finally {
			previewing = false;
		}
	}

	// ---- La foto: pegarla (⌘V), arrastrarla, elegir un archivo o poner su enlace ----
	let uploading = $state(false);
	let dragOver = $state(false);
	async function uploadImage(file: File | null | undefined) {
		if (!file || !draft) return;
		if (!file.type.startsWith('image/')) return ui.error('Eso no es una foto');
		if (file.size > 8 * 1024 * 1024) return ui.error('La foto pesa demasiado (máximo 8 MB)');
		uploading = true;
		try {
			const res = await fetch('/api/gifts/image', { method: 'POST', body: file, headers: { 'content-type': file.type } });
			const j = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(j.message || 'No he podido subir la foto');
			if (draft) draft.image = j.url;
		} catch (e) {
			ui.error(e);
		} finally {
			uploading = false;
		}
	}
	/** Pegar en cualquier sitio del formulario: si es una imagen, es la foto */
	function onPaste(e: ClipboardEvent) {
		const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
		if (!item) return;
		e.preventDefault();
		uploadImage(item.getAsFile());
	}
	function onDrop(e: DragEvent) {
		e.preventDefault();
		dragOver = false;
		uploadImage([...(e.dataTransfer?.files ?? [])].find((f) => f.type.startsWith('image/')));
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (!draft) return;
		const d = draft;
		const p = data.people.find((x) => x.name.toLowerCase() === d.person.trim().toLowerCase());
		const payload = {
			link: d.link,
			title: d.title,
			image: d.image,
			price: d.price,
			occasion: d.occasion,
			status: d.status,
			notes: d.notes,
			...(p ? { person_id: p.id } : d.person.trim() ? { person_name: d.person.trim() } : { person_id: null })
		};
		saving = true;
		try {
			if (d.id) await api(`/api/gifts/${d.id}`, { method: 'PATCH', body: payload });
			else await api('/api/gifts', { body: payload });
			draft = null;
			lastPreview = '';
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			saving = false;
		}
	}

	// Lo apuntado por TARS llega sin foto ni precio (el servidor no abre enlaces que proponga la IA):
	// se traen desde aquí, cuando tú lo pides
	let filling = $state(false);
	async function fillFromShop(g: Gift) {
		if (!g.link) return;
		filling = true;
		try {
			const r = await api<{ title: string | null; image: string | null; price: number | null; error?: string }>(`/api/gifts/preview?url=${encodeURIComponent(g.link)}`);
			if (r.error) throw new Error(r.error);
			const body: Record<string, unknown> = {};
			if (!g.image && r.image) body.image = r.image;
			if (g.price == null && r.price != null) body.price = r.price;
			if (r.title && /^[\w.-]+\.[a-z]{2,}$/i.test(g.title)) body.title = r.title;
			if (!Object.keys(body).length) return ui.toast('La tienda no da más datos');
			await api(`/api/gifts/${g.id}`, { method: 'PATCH', body });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			filling = false;
		}
	}

	async function setStatus(g: Gift, status: GiftStatus) {
		try {
			await api(`/api/gifts/${g.id}`, { method: 'PATCH', body: { status } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function remove(g: Gift) {
		if (!confirm(`¿Quitar «${g.title}»? Si solo ya no vale, mejor márcalo como descartado.`)) return;
		try {
			await api(`/api/gifts/${g.id}`, { method: 'DELETE' });
			if (openId === g.id) openId = null;
			await invalidateAll();
			ui.toast(`Quitado: ${g.title}`);
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Fechas que apuntas tú (santo, aniversario, algo especial) -------------------------
	const occasionNames = $derived([...new Set([...OCCASIONS, ...data.events.map((e) => e.name)])]);
	let evDlg: HTMLDialogElement | undefined = $state();
	type EvDraft = { id: number | null; name: string; date: string; yearly: boolean; person: string };
	let ev = $state<EvDraft | null>(null);
	let evSaving = $state(false);
	$effect(() => {
		if (!evDlg) return;
		if (ev && !evDlg.open) evDlg.showModal();
		else if (!ev && evDlg.open) evDlg.close();
	});
	const todayIso = () => {
		const d = new Date();
		return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	};
	/** «MM-DD» → la próxima vez que cae, para el selector de fecha */
	const nextOf = (md: string) => {
		const t = todayIso();
		const y = Number(t.slice(0, 4));
		return `${y}-${md}` >= t ? `${y}-${md}` : `${y + 1}-${md}`;
	};
	const evWhen = (e: GiftEvent) => {
		const full = e.date.length === 5 ? nextOf(e.date) : e.date;
		const [y, m, d] = full.split('-').map(Number);
		const f = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', ...(e.date.length === 5 ? {} : { year: 'numeric' }), timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d));
		return e.date.length === 5 ? `${f} · cada año` : f;
	};
	function newEvent() {
		ev = { id: null, name: '', date: '', yearly: true, person: selected ? String(selected.id) : '' };
		tick().then(() => document.getElementById('ev-name')?.focus());
	}
	function editEvent(e: GiftEvent) {
		ev = { id: e.id, name: e.name, date: e.date.length === 5 ? nextOf(e.date) : e.date, yearly: e.date.length === 5, person: e.person_id ? String(e.person_id) : '' };
	}
	async function saveEvent(e: SubmitEvent) {
		e.preventDefault();
		if (!ev) return;
		const body = { name: ev.name, date: ev.date, yearly: ev.yearly, person_id: ev.person ? Number(ev.person) : null };
		evSaving = true;
		try {
			if (ev.id) await api(`/api/gifts/events/${ev.id}`, { method: 'PATCH', body });
			else await api('/api/gifts/events', { body });
			ev = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			evSaving = false;
		}
	}
	async function removeEvent() {
		if (!ev?.id || !confirm(`¿Quitar «${ev.name}»? Los regalos apuntados para esa ocasión se quedan.`)) return;
		try {
			await api(`/api/gifts/events/${ev.id}`, { method: 'DELETE' });
			ev = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		}
	}

	// ---- Personas -----------------------------------------------------------------------
	let newPerson = $state('');
	async function addPersonQuick(e: SubmitEvent) {
		e.preventDefault();
		const name = newPerson.trim();
		if (!name) return;
		try {
			const p = await api<{ id: number }>('/api/gifts/people', { body: { name } });
			newPerson = '';
			await invalidateAll();
			who = p.id;
		} catch (err) {
			ui.error(err);
		}
	}
	async function savePerson(field: 'notes' | 'birthday' | 'name', value: string) {
		if (!selected) return;
		if ((selected[field] ?? '') === value) return;
		try {
			await api(`/api/gifts/people/${selected.id}`, { method: 'PATCH', body: { [field]: value } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			await invalidateAll();
		}
	}
	async function removePerson() {
		if (!selected) return;
		if (!confirm(`¿Quitar a ${selected.name}? Sus ideas se quedan, sin persona.`)) return;
		try {
			await api(`/api/gifts/people/${selected.id}`, { method: 'DELETE' });
			who = 'all';
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
</script>

<svelte:head><title>Regalos</title></svelte:head>

<div class="page" class:discreet>
	<header class="head">
		<div>
			<h1 class="serif">Regalos</h1>
			<p class="sub">
				{#if pendingAll.length}
					{pendingAll.length} {pendingAll.length === 1 ? 'pendiente' : 'pendientes'}{pendingSum ? ` · ${eur(pendingSum)} en total` : ''} · solo lo ves tú
				{:else}
					Ideas por persona, con su enlace y su precio. Solo lo ves tú: no sale en los resúmenes ni en el altavoz.
				{/if}
			</p>
		</div>
		<div class="tools">
			<button class="btn btn-soft" onclick={toggleDiscreet} aria-pressed={discreet} title="Difumina todo hasta que pases por encima">
				<Icon name={discreet ? 'eye-off' : 'eye'} size={16} />{discreet ? 'Discreto' : 'Visible'}
			</button>
			<button class="btn btn-dark" onclick={openNew}><Icon name="plus" size={16} />Añadir regalo</button>
		</div>
	</header>

	<section class="occ" aria-label="Lo que se acerca">
		{#each data.occasions.slice(0, 5) as o (o.key)}
			{@const evt = o.eventId ? data.events.find((e) => e.id === o.eventId) : null}
			<svelte:element this={evt ? 'button' : 'div'} class="oc" class:soon={o.days <= 14} class:tap={!!evt} onclick={evt ? () => editEvent(evt) : undefined} title={evt ? 'Cambiar esta fecha' : undefined} role={evt ? undefined : 'group'}>
					<div class="ol">
						<span class="ot blur" translate="no">{o.label}</span>
						<span class="tiny muted">
							{o.ideas + o.bought ? `${o.ideas} ${o.ideas === 1 ? 'idea' : 'ideas'} · ${o.bought} ${o.bought === 1 ? 'comprado' : 'comprados'}` : 'Nada apuntado'}{o.budget ? ` · ${eur(o.budget)}` : ''}
						</span>
					</div>
					<div class="od"><span class="serif n">{o.days === 0 ? 'Hoy' : o.days}</span>{#if o.days > 0}<span class="tiny muted">{o.days === 1 ? 'día' : 'días'}</span>{/if}</div>
			</svelte:element>
		{/each}
		<button class="oc add" onclick={newEvent}>
			<Icon name="plus" size={16} />
			<span class="ol"><span class="ot">Añadir fecha</span><span class="tiny muted">{data.events.length ? `${data.events.length} tuyas` : 'Un santo, un aniversario…'}</span></span>
		</button>
	</section>

	<div class="layout">
		<aside class="card side">
			<h2 class="card-title">Personas</h2>
			<ul class="plain who">
				<li>
					<button class:on={who === 'all'} onclick={() => (who = 'all')}>
						<span class="av all"><Icon name="gift" size={13} /></span><span class="nm">Todas</span><span class="ct">{count('all')}</span>
					</button>
				</li>
				{#each data.people as p (p.id)}
					<li>
						<button class:on={who === p.id} onclick={() => (who = p.id)}>
							<span class="av blur" translate="no">{initial(p.name)}</span><span class="nm blur" translate="no">{p.name}</span><span class="ct">{count(p.id) || ''}</span>
						</button>
					</li>
				{/each}
				{#if data.gifts.some((g) => !g.person_id)}
					<li>
						<button class:on={who === 'none'} onclick={() => (who = 'none')}>
							<span class="av all">?</span><span class="nm">Sin persona</span><span class="ct">{count('none')}</span>
						</button>
					</li>
				{/if}
			</ul>
			<form class="addp" onsubmit={addPersonQuick}>
				<Icon name="plus" size={14} />
				<input bind:value={newPerson} placeholder="Añadir persona" maxlength="80" aria-label="Persona nueva" />
			</form>
		</aside>

		<main class="main">
			{#if selected}
				<section class="card pcard">
					<div class="phead">
						<span class="av big blur" translate="no">{initial(selected.name)}</span>
						<div class="pid">
							<input class="pname blur" value={selected.name} onchange={(e) => savePerson('name', e.currentTarget.value)} aria-label="Nombre" translate="no" />
							<span class="small muted">
								{count(selected.id)} {count(selected.id) === 1 ? 'pendiente' : 'pendientes'}{selected.birthday ? ` · cumple el ${bday(selected.birthday)}` : ''}
							</span>
						</div>
						<button class="btn btn-ghost btn-sm" onclick={removePerson}>Quitar</button>
					</div>
					<div class="pgrid">
						<div class="field">
							<label for="p-bday">Cumpleaños</label>
							<input id="p-bday" class="input" value={selected.birthday ? `${selected.birthday.slice(3)}/${selected.birthday.slice(0, 2)}` : ''} placeholder="día/mes" onchange={(e) => savePerson('birthday', e.currentTarget.value)} />
						</div>
						<div class="field">
							<label for="p-notes">Lo que le gusta, tallas, lo que ya tiene…</label>
							<textarea id="p-notes" class="input blur" rows="2" value={selected.notes ?? ''} onchange={(e) => savePerson('notes', e.currentTarget.value)} maxlength="2000"></textarea>
						</div>
					</div>
				</section>
			{/if}

			<div class="filters">
				<div class="seg">
					{#each VIEWS as v (v.id)}
						{@const n = viewCount(v.id)}
						<button aria-pressed={view === v.id} onclick={() => (view = v.id)}>{v.label}{#if n}<span class="vn">{n}</span>{/if}</button>
					{/each}
				</div>
				{#if total}<span class="small muted sum">{shown.length} {shown.length === 1 ? 'regalo' : 'regalos'} · <strong>{eur(total)}</strong></span>{/if}
			</div>

			{#if shown.length}
				<ul class="plain grid">
					{#each shown as g (g.id)}
						{@const p = person(g.person_id)}
						<li class="gift st-{g.status}">
							<button class="hit" onclick={() => (openId = g.id)} aria-label="Ver {g.title}"></button>
							<div class="ph" class:empty={!g.image}>
								{#if g.image}
									<img class="blur" src={g.image} alt="" referrerpolicy="no-referrer" loading="lazy" />
									<span class="veil" aria-hidden="true"></span>
								{:else}
									<Icon name="gift" size={28} />
								{/if}
								{#if g.status !== 'idea'}<span class="stb">{GIFT_STATUS_LABEL[g.status]}</span>{/if}
							</div>
							<div class="gb">
								<h3 class="title blur" translate="no">{g.title}</h3>
								<div class="pr">
									{#if g.price != null}<span class="price blur">{eur(g.price)}</span>{/if}
									{#if g.link}<span class="site blur">{site(g.link)}</span>{/if}
								</div>
								{#if p || g.occasion}
									<div class="meta">
										{#if p}<span class="chip blur" translate="no">{p.name}</span>{/if}
										{#if g.occasion}<span class="chip soft blur" translate="no">{g.occasion}</span>{/if}
									</div>
								{/if}
								{#if g.notes}<p class="notes blur" translate="no">{g.notes}</p>{/if}
							</div>
							<div class="gfoot">
								<select class="st" value={g.status} onchange={(e) => setStatus(g, e.currentTarget.value as GiftStatus)} aria-label="Estado">
									{#each GIFT_STATUSES as s}<option value={s}>{GIFT_STATUS_LABEL[s]}</option>{/each}
								</select>
								<span class="ga">
									{#if g.link}<a class="mini ext" href={g.link} target="_blank" rel="noopener noreferrer" aria-label="Abrir en la tienda"><Icon name="external" size={14} /></a>{/if}
									<button class="mini" onclick={() => edit(g)} aria-label="Editar"><Icon name="edit" size={14} /></button>
									<button class="mini" onclick={() => remove(g)} aria-label="Quitar"><Icon name="trash" size={14} /></button>
								</span>
							</div>
						</li>
					{/each}
				</ul>
			{:else}
				<div class="card empty">
					<span class="eic"><Icon name="gift" size={22} /></span>
					<p class="muted small">
						{#if data.gifts.length}Nada aquí con este filtro.{:else}Todavía no hay ideas. Pega el enlace de algo que hayas visto y lo apunto con su foto y su precio; también puedes decírselo a TARS («apunta de regalo para Sofía…»).{/if}
					</p>
					<button class="btn btn-soft btn-sm" onclick={openNew}><Icon name="plus" size={14} />Añadir regalo</button>
				</div>
			{/if}
		</main>
	</div>
</div>

<!-- Ficha de un regalo -->
<dialog class="dlg detail" class:discreet bind:this={detailDlg} onclose={() => (openId = null)} aria-label="Regalo">
	{#if opened}
		{@const g = opened}
		{@const p = person(g.person_id)}
		<div class="dwrap">
			<div class="dph" class:empty={!g.image}>
				{#if g.image}<img class="blur" src={g.image} alt="" referrerpolicy="no-referrer" /><span class="veil" aria-hidden="true"></span>{:else}<Icon name="gift" size={40} />{/if}
			</div>
			<div class="dbody">
				<div class="dtop">
					<div class="meta">
						{#if p}<button class="chip blur" onclick={() => ((who = p.id), (openId = null))} translate="no">{p.name}</button>{/if}
						{#if g.occasion}<span class="chip soft blur" translate="no">{g.occasion}</span>{/if}
					</div>
					<button class="btn btn-icon btn-soft" onclick={() => (openId = null)} aria-label="Cerrar"><Icon name="close" size={16} /></button>
				</div>
				<h2 class="dtitle blur" translate="no">{g.title}</h2>
				<div class="dprice">
					{#if g.price != null}<span class="serif blur">{eur(g.price)}</span>{/if}
					{#if g.link}<a class="btn btn-soft btn-sm" href={g.link} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} />Ver en {site(g.link) || 'la tienda'}</a>{/if}
					{#if g.link && (!g.image || g.price == null)}<button class="btn btn-soft btn-sm" onclick={() => fillFromShop(g)} disabled={filling}>{filling ? 'Mirando la tienda…' : 'Traer foto y precio'}</button>{/if}
				</div>
				{#if g.notes}
					<div class="dnotes blur" translate="no">{g.notes}</div>
				{/if}
				<div class="dstat seg" role="group" aria-label="Estado">
					{#each GIFT_STATUSES as s}
						<button aria-pressed={g.status === s} onclick={() => setStatus(g, s)}>{GIFT_STATUS_LABEL[s]}</button>
					{/each}
				</div>
				<div class="dfoot">
					<button class="btn btn-ghost btn-sm" onclick={() => remove(g)}><Icon name="trash" size={14} />Quitar</button>
					<span class="spacer"></span>
					<button class="btn btn-dark btn-sm" onclick={() => edit(g)}><Icon name="edit" size={14} />Editar</button>
				</div>
			</div>
		</div>
	{/if}
</dialog>

<!-- Nuevo o editar -->
<dialog class="dlg formd" bind:this={formDlg} onclose={() => ((draft = null), (lastPreview = ''))} aria-labelledby="gf-title">
	{#if draft}
		<form class="form" onsubmit={save} onpaste={onPaste}>
			<header class="fhead">
				<h2 id="gf-title" class="serif">{draft.id ? 'Editar regalo' : 'Regalo nuevo'}</h2>
				<button type="button" class="btn btn-icon btn-soft" onclick={() => (draft = null)} aria-label="Cerrar"><Icon name="close" size={16} /></button>
			</header>
			<div class="field">
				<label for="g-link">Enlace <span class="hint">{previewing ? 'mirando la tienda…' : 'pégalo y relleno el resto'}</span></label>
				<input id="g-link" class="input" type="url" inputmode="url" placeholder="https://…" bind:value={draft.link} onblur={preview} onpaste={() => setTimeout(preview, 50)} />
			</div>
			<div
				class="drop"
				class:over={dragOver}
				role="group"
				aria-label="Foto del regalo"
				ondragover={(e) => {
					e.preventDefault();
					dragOver = true;
				}}
				ondragleave={() => (dragOver = false)}
				ondrop={onDrop}
			>
				<div class="dimg" class:empty={!draft.image}>
					{#if draft.image}<img src={draft.image} alt="" referrerpolicy="no-referrer" />{:else}<Icon name="image" size={22} />{/if}
				</div>
				<div class="dz">
					<span class="small">{uploading ? 'Subiendo la foto…' : draft.image ? 'Para cambiarla, pega otra (⌘V) o arrástrala aquí' : 'Foto: pégala (⌘V) o arrástrala aquí'}</span>
					<div class="dzb">
						<label class="btn btn-soft btn-sm">
							<Icon name="upload" size={14} />Elegir
							<input class="sr-only" type="file" accept="image/*" onchange={(e) => uploadImage(e.currentTarget.files?.[0])} />
						</label>
						<input class="input imgurl" type="url" placeholder="…o el enlace de la foto" value={draft.image.startsWith('/api/') ? '' : draft.image} onchange={(e) => draft && (draft.image = e.currentTarget.value.trim())} />
						{#if draft.image}<button type="button" class="link small" onclick={() => draft && (draft.image = '')}>Quitar</button>{/if}
					</div>
				</div>
			</div>
			<div class="field">
				<label for="g-title">Qué</label>
				<input id="g-title" class="input" bind:value={draft.title} maxlength="200" required placeholder="Unos auriculares, un libro…" />
			</div>
			<div class="fgrid">
				<div class="field">
					<label for="g-person">Para</label>
					<input id="g-person" class="input" bind:value={draft.person} list="g-people" placeholder="Nueva o de la lista" maxlength="80" />
					<datalist id="g-people">{#each data.people as p (p.id)}<option value={p.name}></option>{/each}</datalist>
				</div>
				<div class="field">
					<label for="g-occ">Ocasión</label>
					<input id="g-occ" class="input" bind:value={draft.occasion} list="g-occ-l" placeholder="Navidad, cumpleaños…" maxlength="60" />
					<datalist id="g-occ-l">{#each occasionNames as o}<option value={o}></option>{/each}</datalist>
				</div>
				<div class="field">
					<label for="g-price">Precio (€)</label>
					<input id="g-price" class="input" bind:value={draft.price} inputmode="decimal" placeholder="0" />
				</div>
				<div class="field">
					<label for="g-status">Estado</label>
					<select id="g-status" class="input" bind:value={draft.status}>
						{#each GIFT_STATUSES as s}<option value={s}>{GIFT_STATUS_LABEL[s]}</option>{/each}
					</select>
				</div>
			</div>
			<div class="field">
				<label for="g-notes">Notas</label>
				<textarea id="g-notes" class="input" rows="5" bind:value={draft.notes} maxlength="2000" placeholder="Talla, color, dónde lo vio, si ya tiene uno…"></textarea>
			</div>
			<footer class="ffoot">
				<button type="button" class="btn btn-ghost" onclick={() => (draft = null)}>Cancelar</button>
				<button class="btn btn-dark" disabled={saving || uploading}>{saving ? 'Guardando…' : draft.id ? 'Guardar' : 'Añadir'}</button>
			</footer>
		</form>
	{/if}
</dialog>

<!-- Fechas que apuntas tú -->
<dialog class="dlg formd evd" bind:this={evDlg} onclose={() => (ev = null)} aria-labelledby="ev-title">
	{#if ev}
		<form class="form" onsubmit={saveEvent}>
			<header class="fhead">
				<h2 id="ev-title" class="serif">{ev.id ? 'Cambiar fecha' : 'Fecha especial'}</h2>
				<button type="button" class="btn btn-icon btn-soft" onclick={() => (ev = null)} aria-label="Cerrar"><Icon name="close" size={16} /></button>
			</header>
			<p class="small muted evhint">Sale arriba cuando se acerca, como Navidad o los cumpleaños. Los regalos con esta ocasión cuentan para ella.</p>
			<div class="field">
				<label for="ev-name">Qué es</label>
				<input id="ev-name" class="input" bind:value={ev.name} maxlength="60" required placeholder="Santo de mamá, aniversario, graduación…" />
			</div>
			<div class="fgrid">
				<div class="field">
					<label for="ev-date">Día</label>
					<input id="ev-date" class="input" type="date" bind:value={ev.date} required />
				</div>
				<div class="field">
					<label for="ev-person">De quién <span class="hint">opcional</span></label>
					<select id="ev-person" class="input" bind:value={ev.person}>
						<option value="">De nadie en concreto</option>
						{#each data.people as p (p.id)}<option value={String(p.id)}>{p.name}</option>{/each}
					</select>
				</div>
			</div>
			<label class="check"><input type="checkbox" bind:checked={ev.yearly} />Se repite cada año</label>
			{#if data.events.length}
				<div class="evlist">
					<span class="tiny muted">Tus fechas</span>
					<ul class="plain">
						{#each data.events as e (e.id)}
							<li>
								<button type="button" class:on={ev.id === e.id} onclick={() => editEvent(e)}>
									<span class="evn" translate="no">{e.name}{#if e.person_id}<span class="muted"> · {data.people.find((p) => p.id === e.person_id)?.name ?? ''}</span>{/if}</span>
									<span class="tiny muted">{evWhen(e)}</span>
								</button>
							</li>
						{/each}
					</ul>
				</div>
			{/if}
			<footer class="ffoot">
				{#if ev.id}<button type="button" class="btn btn-ghost danger" onclick={removeEvent}>Quitar</button><span class="spacer"></span>{/if}
				<button type="button" class="btn btn-ghost" onclick={() => (ev = null)}>Cancelar</button>
				<button class="btn btn-dark" disabled={evSaving}>{evSaving ? 'Guardando…' : ev.id ? 'Guardar' : 'Añadir'}</button>
			</footer>
		</form>
	{/if}
</dialog>

<style>
	.page {
		display: grid;
		gap: 20px;
		max-width: 1160px;
		margin: 0 auto;
		min-width: 0;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
		flex-wrap: wrap;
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
	.tools {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
	/* Modo discreto: un cristal esmerilado sobre las fotos y los textos muy difuminados, de forma
	   que no se intuye ni el objeto ni lo que pone. Se ve al pasar por encima o tocar la tarjeta */
	.veil {
		position: absolute;
		inset: 0;
		pointer-events: none;
		opacity: 0;
		transition: opacity 0.2s ease;
	}
	.discreet .veil {
		background: color-mix(in srgb, var(--card) 55%, transparent);
		-webkit-backdrop-filter: blur(34px) saturate(0.5);
		backdrop-filter: blur(34px) saturate(0.5);
	}
	.discreet .veil:not(:is(.gift:hover, .gift:focus-within, .detail:hover) *) {
		opacity: 1;
	}
	.discreet .blur:not(img) {
		transition:
			filter 0.2s ease,
			opacity 0.2s ease;
	}
	.discreet .blur:not(img):not(:hover, :focus):not(:is(.gift:hover, .gift:focus-within, .detail:hover, .oc:hover, .who button:hover) *) {
		filter: blur(9px);
		opacity: 0.55;
		user-select: none;
	}

	/* ---- Lo que se acerca ---- */
	.occ {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 12px;
	}
	.oc {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 20px;
		padding: 14px 18px;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		min-width: 0;
	}
	.oc.soon {
		background: var(--pop-bg);
		color: var(--pop-text);
		border-color: var(--pop-bg);
	}
	.oc.soon .muted {
		color: inherit;
		opacity: 0.75;
	}
	button.oc {
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.oc.soon {
		color: var(--pop-text);
	}
	.oc.tap:hover {
		filter: brightness(1.06);
	}
	.oc.add {
		justify-content: flex-start;
		gap: 12px;
		background: none;
		border-style: dashed;
		color: var(--muted);
	}
	.oc.add:hover {
		color: var(--ink);
		border-color: var(--ink-3, var(--muted));
	}
	.oc.add .ot {
		color: var(--ink);
	}
	.evhint {
		margin: -6px 0 0;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		width: fit-content;
		font-size: 14px;
		white-space: nowrap;
		cursor: pointer;
	}
	.check input {
		flex: none;
		width: 16px;
		height: 16px;
		margin: 0;
	}
	.evlist {
		display: grid;
		gap: 6px;
		padding-top: 4px;
		border-top: 1px solid var(--line);
	}
	.evlist ul {
		display: grid;
		gap: 2px;
		max-height: 180px;
		overflow: auto;
	}
	.evlist button {
		all: unset;
		box-sizing: border-box;
		width: 100%;
		display: flex;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 10px;
		border-radius: 10px;
		cursor: pointer;
		font-size: 14px;
	}
	.evlist button:hover,
	.evlist button.on {
		background: var(--chip);
	}
	.evn {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.danger {
		color: var(--danger, #d33);
	}
	.ol {
		display: grid;
		gap: 2px;
		min-width: 0;
	}
	.ot {
		font-weight: 600;
		font-size: 14px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.od {
		display: flex;
		align-items: baseline;
		gap: 4px;
	}
	.n {
		font-size: 34px;
		line-height: 1;
	}

	/* ---- Personas ---- */
	.layout {
		display: grid;
		grid-template-columns: 240px minmax(0, 1fr);
		gap: 20px;
		align-items: start;
	}
	.side {
		position: sticky;
		top: 16px;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 10px;
		min-width: 0;
	}
	.who li {
		min-width: 0;
	}
	.side .card-title {
		margin: 0 0 2px;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.who {
		display: grid;
		gap: 2px;
	}
	.who button {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 10px;
		background: none;
		border: 0;
		padding: 6px 10px 6px 6px;
		border-radius: 12px;
		font: inherit;
		font-size: 14px;
		color: var(--ink);
		cursor: pointer;
		text-align: left;
		min-width: 0;
	}
	.who button:hover {
		background: var(--chip);
	}
	.who button.on {
		background: var(--ink);
		color: var(--bg);
	}
	.av {
		flex: none;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 12px;
		font-weight: 600;
		background: var(--chip);
		color: var(--ink);
	}
	.who button.on .av {
		background: var(--bg);
		color: var(--ink);
	}
	.av.all {
		color: var(--muted);
	}
	.av.big {
		width: 48px;
		height: 48px;
		font-size: 20px;
	}
	.nm {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.ct {
		font-size: 12px;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.who button.on .ct {
		color: inherit;
		opacity: 0.7;
	}
	.addp {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 8px 12px;
		border: 1.5px dashed var(--line);
		border-radius: 12px;
		color: var(--muted);
	}
	.addp:focus-within {
		border-color: var(--ink);
		color: var(--ink);
	}
	.addp input {
		border: 0;
		background: none;
		font: inherit;
		font-size: 13.5px;
		color: var(--ink);
		outline: none;
		min-width: 0;
		flex: 1;
		padding: 0;
	}
	.main {
		display: grid;
		gap: 16px;
		min-width: 0;
	}
	.pcard {
		display: grid;
		gap: 14px;
	}
	.phead {
		display: flex;
		align-items: center;
		gap: 14px;
	}
	.pid {
		display: grid;
		gap: 2px;
		flex: 1;
		min-width: 0;
	}
	.pname {
		font: inherit;
		font-size: 20px;
		font-weight: 600;
		border: 0;
		background: none;
		color: var(--ink);
		padding: 0;
		min-width: 0;
		border-radius: 6px;
	}
	.pname:focus {
		outline: 2px solid var(--line);
		outline-offset: 2px;
	}
	.pgrid {
		display: grid;
		grid-template-columns: 150px minmax(0, 1fr);
		gap: 12px;
	}

	/* ---- Filtros ---- */
	.filters {
		min-width: 0;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}
	.filters .seg {
		max-width: 100%;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.filters .seg button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		white-space: nowrap;
		cursor: pointer;
	}
	.vn {
		font-size: 11px;
		opacity: 0.6;
		font-variant-numeric: tabular-nums;
	}
	.sum strong {
		color: var(--ink);
		font-weight: 600;
	}

	/* ---- Tarjetas ---- */
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
		gap: 16px;
	}
	.gift {
		position: relative;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 22px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		min-width: 0;
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.gift:hover {
		transform: translateY(-2px);
		box-shadow: var(--shadow-pop);
	}
	.hit {
		position: absolute;
		inset: 0;
		z-index: 1;
		background: none;
		border: 0;
		cursor: pointer;
		border-radius: inherit;
	}
	.hit:focus-visible {
		outline: 2px solid var(--ink);
		outline-offset: -2px;
	}
	.gift.st-regalado,
	.gift.st-descartado {
		opacity: 0.6;
	}
	.ph {
		position: relative;
		aspect-ratio: 4 / 3;
		min-height: 0;
		overflow: hidden;
		background: #fff;
		display: grid;
		place-items: center;
		border-bottom: 1px solid var(--line);
	}
	.ph.empty {
		background: var(--chip);
		color: var(--muted);
		border-bottom: 0;
	}
	.ph img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		object-fit: contain;
		padding: 14px;
		box-sizing: border-box;
	}
	.stb {
		position: absolute;
		top: 10px;
		left: 10px;
		font-size: 11.5px;
		font-weight: 600;
		padding: 3px 9px;
		border-radius: 99px;
		background: var(--ink);
		color: var(--bg);
	}
	.gb {
		padding: 14px 16px 6px;
		display: grid;
		gap: 8px;
		align-content: start;
		flex: 1;
		min-width: 0;
	}
	.title {
		margin: 0;
		font-weight: 600;
		font-size: 14.5px;
		line-height: 1.35;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.pr {
		display: flex;
		align-items: baseline;
		gap: 8px;
		min-width: 0;
	}
	.price {
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		font-size: 16px;
		white-space: nowrap;
	}
	.site {
		font-size: 12px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		align-items: center;
	}
	.chip {
		font: inherit;
		font-size: 12px;
		padding: 2px 10px;
		border-radius: 999px;
		background: var(--chip);
		border: 0;
		color: var(--ink);
	}
	.chip.soft {
		background: transparent;
		border: 1px solid var(--line);
		color: var(--muted);
	}
	button.chip {
		cursor: pointer;
	}
	/* En la tarjeta, la descripción es un adelanto: entera, en la ficha */
	.notes {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--muted);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.gfoot {
		position: relative;
		z-index: 2;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 8px 12px 12px 16px;
	}
	.st {
		font: inherit;
		font-size: 12.5px;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 4px 10px;
		background: var(--card);
		color: var(--ink);
		cursor: pointer;
	}
	.st-comprado .st {
		background: var(--ink);
		color: var(--bg);
		border-color: var(--ink);
	}
	.ga {
		display: flex;
		gap: 2px;
	}
	.mini {
		background: none;
		border: 0;
		padding: 6px;
		border-radius: 9px;
		color: var(--muted);
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.mini:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.empty {
		display: grid;
		gap: 12px;
		justify-items: center;
		text-align: center;
		padding: 36px 24px;
	}
	.empty p {
		margin: 0;
		max-width: 46ch;
	}
	.eic {
		width: 48px;
		height: 48px;
		border-radius: 50%;
		background: var(--chip);
		color: var(--muted);
		display: grid;
		place-items: center;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		cursor: pointer;
		font: inherit;
	}
	.spacer {
		flex: 1;
	}

	/* ---- Diálogos ---- */
	.dlg {
		border: 0;
		padding: 0;
		border-radius: var(--radius-xl);
		background: var(--card);
		color: var(--ink);
		max-height: calc(100dvh - 24px);
		box-shadow: var(--shadow-pop);
		overflow: auto;
	}
	.dlg::backdrop {
		background: rgb(14 15 18 / 0.35);
		backdrop-filter: blur(3px);
	}
	.dlg[open] {
		animation: pop 0.22s cubic-bezier(0.2, 0.9, 0.3, 1.1);
	}
	.detail {
		width: min(820px, calc(100vw - 24px));
	}
	.dwrap {
		display: grid;
		grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
		min-height: 360px;
	}
	.dph {
		position: relative;
		background: #fff;
		display: grid;
		place-items: center;
		border-right: 1px solid var(--line);
		min-height: 260px;
	}
	.dph.empty {
		background: var(--chip);
		color: var(--muted);
		border-right: 0;
	}
	.dph img {
		width: 100%;
		height: 100%;
		max-height: 520px;
		object-fit: contain;
		padding: 24px;
		box-sizing: border-box;
	}
	.dbody {
		padding: 22px 24px 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.dtop {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 10px;
	}
	.dtitle {
		margin: 0;
		font-size: 22px;
		line-height: 1.25;
		font-weight: 600;
		overflow-wrap: anywhere;
	}
	.dprice {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
	}
	.dprice .serif {
		font-size: 34px;
		line-height: 1;
	}
	.dnotes {
		white-space: pre-line;
		overflow-wrap: anywhere;
		font-size: 14px;
		line-height: 1.55;
		background: var(--chip);
		border-radius: 14px;
		padding: 12px 14px;
		max-height: 260px;
		overflow: auto;
	}
	.dstat {
		align-self: flex-start;
		max-width: 100%;
		overflow-x: auto;
	}
	.dstat button {
		cursor: pointer;
		white-space: nowrap;
	}
	.dfoot {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: auto;
		padding-top: 4px;
	}
	.formd {
		width: min(620px, calc(100vw - 24px));
	}
	.form {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.fhead {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.fhead h2 {
		margin: 0;
		font-size: 34px;
		line-height: 1;
	}
	.hint {
		color: var(--muted);
		opacity: 0.8;
		font-weight: 400;
	}
	.fgrid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.drop {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 10px;
		border: 1.5px dashed var(--line);
		border-radius: 16px;
		min-width: 0;
	}
	.drop.over {
		border-color: var(--ink);
		background: var(--chip);
	}
	.dimg {
		flex: none;
		width: 84px;
		height: 84px;
		border-radius: 12px;
		background: #fff;
		border: 1px solid var(--line);
		display: grid;
		place-items: center;
		overflow: hidden;
	}
	.dimg.empty {
		background: var(--chip);
		border: 0;
		color: var(--muted);
	}
	.dimg img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		padding: 6px;
		box-sizing: border-box;
	}
	.dz {
		display: grid;
		gap: 8px;
		min-width: 0;
		flex: 1;
	}
	.dzb {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
	}
	.dzb label.btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}
	.imgurl {
		flex: 1;
		min-width: 150px;
		font-size: 13px;
	}
	.ffoot {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		padding-top: 4px;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translateY(10px) scale(0.98);
		}
	}

	@media (max-width: 860px) {
		h1 {
			font-size: 44px;
		}
		.layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.side {
			position: static;
			padding: 14px;
		}
		.side .card-title {
			display: none;
		}
		.who {
			display: flex;
			gap: 6px;
			overflow-x: auto;
			scrollbar-width: none;
		}
		.who li {
			flex: none;
		}
		.who button {
			background: var(--chip);
			border-radius: 999px;
			padding: 4px 12px 4px 4px;
			gap: 8px;
		}
		.who .av {
			width: 24px;
			height: 24px;
			background: var(--card);
		}
		.nm {
			overflow: visible;
		}
		.pgrid {
			grid-template-columns: minmax(0, 1fr);
		}
	}
	@media (max-width: 560px) {
		.grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 10px;
		}
		.gb {
			padding: 10px 12px 4px;
		}
		.gfoot {
			padding: 6px 8px 10px 12px;
		}
		.st {
			max-width: 104px;
		}
		.notes,
		.ext {
			display: none;
		}
		.ph.empty {
			aspect-ratio: 16 / 9;
		}
		.dlg {
			margin: auto auto 0;
			width: 100%;
			max-width: 100%;
			border-radius: var(--radius-xl) var(--radius-xl) 0 0;
			padding-bottom: env(safe-area-inset-bottom);
		}
		.dwrap {
			grid-template-columns: minmax(0, 1fr);
			min-height: 0;
		}
		.dph {
			border-right: 0;
			border-bottom: 1px solid var(--line);
			min-height: 0;
			height: 220px;
		}
		.dph img {
			padding: 16px;
		}
		.dbody,
		.form {
			padding: 18px 20px;
		}
		.dnotes {
			max-height: none;
		}
		.fgrid {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
		}
	}
</style>
