<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import type { MailItem, MailList, MailMessage } from '#lib/server/mail.ts';

	let { data } = $props();
	const accounts = $derived(data.accounts);
	const accById = $derived(new Map(accounts.map((a) => [a.id, a])));

	let account = $state<number | null>(null);
	let unread = $state(false);
	/** Vista: todo, urgente, importante, con fecha límite o una categoría (c:entradas…) */
	let view = $state<string>('all');
	let q = $state('');
	let searched = $state('');
	let list = $state<MailList | null>(null);
	let loading = $state(false);
	let counts = $state<Record<number, number>>({});

	let selected = $state<string | null>(null);
	let msg = $state<MailMessage | null>(null);
	let msgError = $state('');
	let opening = $state(false);
	let images = $state(false);
	let busy = $state(false);

	const totalUnread = $derived(Object.values(counts).reduce((s, n) => s + n, 0));
	const prio = (i: MailItem) => i.label?.priority ?? (i.label?.important ? 'important' : 'normal');
	const matches = (i: MailItem, v: string) =>
		v === 'all'
			? true
			: v === 'urgent'
				? prio(i) === 'urgent'
				: v === 'important'
					? prio(i) === 'urgent' || prio(i) === 'important'
					: v === 'due'
						? !!i.label?.due
						: v.startsWith('c:')
							? i.label?.category === v.slice(2)
							: true;
	const shown = $derived.by(() => {
		if (!list) return [];
		const items = list.items.filter((i) => matches(i, view));
		// Con fecha: la más cercana primero
		return view === 'due' ? [...items].sort((a, b) => (a.label!.due! < b.label!.due! ? -1 : 1)) : items;
	});
	const unreadIn = (v: string) => (list ? list.items.filter((i) => !i.seen && matches(i, v)).length : 0);
	const countIn = (v: string) => (list ? list.items.filter((i) => matches(i, v)).length : 0);
	// Las categorías que hay ahora en la bandeja, de más a menos
	const cats = $derived.by(() => {
		const by = new Map<string, number>();
		for (const i of list?.items ?? []) if (i.label) by.set(i.label.category, (by.get(i.label.category) ?? 0) + 1);
		return [...by.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
	});
	const PRIO_LABEL: Record<string, string> = { urgent: 'Urgente', important: 'Importante', normal: 'Normal', low: 'Sin interés' };

	const CAT: Record<string, string> = {
		personal: 'Personal',
		uni: 'Uni',
		trabajo: 'Trabajo',
		clientes: 'Clientes',
		facturas: 'Facturas',
		seguridad: 'Seguridad',
		compras: 'Compras',
		notificaciones: 'Notificaciones',
		boletines: 'Boletines',
		promociones: 'Promociones',
		tramites: 'Trámites',
		entradas: 'Entradas',
		viajes: 'Viajes',
		envios: 'Envíos'
	};
	const dueLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).replace('.', '');

	/** Importante o no, a mano (manda sobre la clasificación automática) */
	async function setImportant(value: boolean) {
		if (!msg) return;
		const ref = msg.ref;
		try {
			await api(`/api/mail/${ref}`, { body: { action: value ? 'important' : 'notimportant' } });
			const label = {
				...(msg.label ?? { category: 'personal' as const, reason: '', action: null, due: null, priority: 'normal' as const }),
				important: value,
				priority: value ? ('important' as const) : ('normal' as const),
				source: 'manual' as const
			};
			if (!value || !label.reason) label.reason = value ? 'Lo has marcado tú' : label.reason;
			msg.label = label;
			const item = list?.items.find((i) => i.ref === ref);
			if (item) item.label = label;
		} catch (e) {
			ui.error(e);
		}
	}

	/** Prioridad a mano: manda sobre lo que diga la IA */
	async function setPrio(p: string) {
		if (!msg) return;
		const ref = msg.ref;
		try {
			await api(`/api/mail/${ref}`, { body: { action: `priority:${p}` } });
			const base = msg.label ?? { category: 'personal' as const, reason: '', action: null, due: null, important: false, priority: 'normal' as const, source: 'manual' as const };
			const label = { ...base, priority: p as typeof base.priority, important: p === 'urgent' || p === 'important', source: 'manual' as const };
			if (!label.reason) label.reason = 'Lo has marcado tú';
			msg.label = label;
			const item = list?.items.find((i) => i.ref === ref);
			if (item) item.label = label;
		} catch (e) {
			ui.error(e);
		}
	}

	/** Regla para el remitente: siempre o nunca importante (y este correo, igual) */
	async function rule(value: boolean) {
		if (!msg?.fromAddress) return;
		try {
			await api('/api/mail/rules', { body: { pattern: msg.fromAddress, important: value } });
			await setImportant(value);
			ui.toast(value ? `Lo de ${msg.fromAddress} será siempre importante` : `Lo de ${msg.fromAddress} no será importante`);
		} catch (e) {
			ui.error(e);
		}
	}

	async function load(fresh = false) {
		if (!accounts.length) return;
		loading = true;
		const p = new URLSearchParams();
		if (account) p.set('account', String(account));
		if (unread) p.set('unread', '1');
		if (searched) p.set('q', searched);
		if (fresh) p.set('fresh', '1');
		try {
			list = await api<MailList>(`/api/mail?${p}`);
		} catch (e) {
			ui.error(e);
		} finally {
			loading = false;
		}
		loadCounts();
	}

	async function loadCounts() {
		try {
			const r = await api<{ counts: { account: number; unread: number }[] }>('/api/mail?counts=1');
			counts = Object.fromEntries(r.counts.map((c) => [c.account, c.unread]));
		} catch {
			/* da igual */
		}
	}

	async function open(item: MailItem) {
		selected = item.ref;
		msg = null;
		msgError = '';
		images = false;
		opening = true;
		try {
			msg = await api<MailMessage>(`/api/mail/${item.ref}`);
			if (!item.seen) {
				item.seen = true;
				if (counts[item.account]) counts[item.account]--;
			}
		} catch (e) {
			msgError = e instanceof Error ? e.message : String(e);
		} finally {
			opening = false;
		}
	}

	async function act(action: 'unread' | 'archive' | 'trash' | 'flag' | 'unflag') {
		if (!msg || busy) return;
		busy = true;
		const ref = msg.ref;
		try {
			await api(`/api/mail/${ref}`, { body: { action } });
			const item = list?.items.find((i) => i.ref === ref);
			if (action === 'archive' || action === 'trash') {
				if (list) list.items = list.items.filter((i) => i.ref !== ref);
				ui.toast(action === 'archive' ? 'Archivado' : 'A la papelera');
				close();
			} else if (action === 'unread') {
				if (item) item.seen = false;
				if (item) counts[item.account] = (counts[item.account] ?? 0) + 1;
				close();
			} else if (msg) {
				msg.flagged = action === 'flag';
				if (item) item.flagged = msg.flagged;
			}
		} catch (e) {
			ui.error(e);
		} finally {
			busy = false;
		}
	}

	function close() {
		selected = null;
		msg = null;
		msgError = '';
	}

	function search(e: SubmitEvent) {
		e.preventDefault();
		searched = q.trim();
		close();
		load();
	}

	function pick(a: number | null) {
		account = a;
		close();
		load();
	}

	const TZ = 'Europe/Madrid';
	const dayKey = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: TZ });
	function when(iso: string): string {
		const d = new Date(iso);
		const today = dayKey(new Date());
		if (dayKey(d) === today) return d.toLocaleTimeString('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
		if (dayKey(new Date(Date.now() - 86_400_000)) === dayKey(d)) return 'ayer';
		const sameYear = d.getFullYear() === new Date().getFullYear();
		return d.toLocaleDateString('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) }).replace('.', '');
	}
	const full = (iso: string) =>
		new Date(iso).toLocaleString('es-ES', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
	const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

	onMount(() => {
		// Desde la búsqueda global: /correo?q=texto
		const fromUrl = new URLSearchParams(location.search).get('q');
		if (fromUrl) q = searched = fromUrl;
		load();
		// Al volver a la pestaña o cada 2 minutos, mira si ha llegado algo
		const t = setInterval(() => document.visibilityState === 'visible' && !loading && load(), 120_000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Correo · dash.</title></svelte:head>

<div class="top">
	<h1 class="serif">Correo</h1>
	{#if accounts.length}
		<form class="search" onsubmit={search} role="search">
			<input class="input" type="search" placeholder="Buscar en todas las cuentas…" bind:value={q} aria-label="Buscar correo" />
		</form>
	{/if}
</div>

{#if !data.encryption && !accounts.length}
	<section class="card empty">
		<p>Para guardar las contraseñas del correo cifradas, primero pon <code>ENCRYPTION_KEY</code> en el <code>.env</code> (genera una con <code>openssl rand -hex 32</code>) y reinicia el contenedor.</p>
	</section>
{:else if !accounts.length}
	<section class="card empty">
		<p>Aún no hay cuentas. Añade tu Gmail o tu Proton en <a href="/ajustes/correo">Ajustes › Correo</a>.</p>
	</section>
{:else}
	<div class="filters">
		<div class="chips">
			<button class="pill" aria-pressed={account === null} onclick={() => pick(null)}>
				Todas{#if totalUnread}<span class="n">{totalUnread}</span>{/if}
			</button>
			{#each accounts as a (a.id)}
				<button class="pill" aria-pressed={account === a.id} onclick={() => pick(a.id)}>
					<i class="dot" style="background: {a.color}"></i>{a.name}{#if counts[a.id]}<span class="n">{counts[a.id]}</span>{/if}
				</button>
			{/each}
		</div>
		<div class="chips">
			<button class="pill" aria-pressed={unread} onclick={() => ((unread = !unread), close(), load())}>Sin leer</button>
			<button class="btn btn-icon btn-soft" onclick={() => load(true)} aria-label="Actualizar" disabled={loading}><Icon name="refresh" /></button>
		</div>
	</div>
	<div class="views" role="group" aria-label="Ver">
		<button class="pill" aria-pressed={view === 'all'} onclick={() => ((view = 'all'), close())}>Todo</button>
		<button class="pill" aria-pressed={view === 'urgent'} onclick={() => ((view = 'urgent'), close())}>
			Urgente{#if unreadIn('urgent')}<span class="n urg">{unreadIn('urgent')}</span>{/if}
		</button>
		<button class="pill" aria-pressed={view === 'important'} onclick={() => ((view = 'important'), close())}>
			Importante{#if unreadIn('important')}<span class="n imp">{unreadIn('important')}</span>{/if}
		</button>
		{#if countIn('due')}
			<button class="pill" aria-pressed={view === 'due'} onclick={() => ((view = 'due'), close())}>Con fecha<span class="n">{countIn('due')}</span></button>
		{/if}
		<span class="sep" aria-hidden="true"></span>
		{#each cats as c (c)}
			<button class="pill" aria-pressed={view === `c:${c}`} onclick={() => ((view = view === `c:${c}` ? 'all' : `c:${c}`), close())}>
				{CAT[c] ?? c}{#if unreadIn(`c:${c}`)}<span class="n">{unreadIn(`c:${c}`)}</span>{/if}
			</button>
		{/each}
	</div>

	{#if searched}
		<p class="small muted searched">
			Resultados de «{searched}» <button class="link" onclick={() => ((q = ''), (searched = ''), load())}>quitar búsqueda</button>
		</p>
	{/if}
	{#each list?.errors ?? [] as e}
		<div class="warn"><Icon name="warning" size={16} /><span><strong translate="no">{e.name}</strong>: {e.message}</span></div>
	{/each}

	<div class="mail" class:reading={selected}>
		<section class="card list" aria-label="Correos">
			{#if !list && loading}
				<p class="muted small pad">Cargando…</p>
			{:else if list && !shown.length}
				<p class="muted small pad">
					{searched ? 'Nada con esa búsqueda.' : view !== 'all' ? 'Nada por aquí.' : unread ? 'No tienes nada sin leer.' : 'Bandeja vacía.'}
				</p>
			{:else if list}
				<ul>
					{#each shown as m (m.ref)}
						{@const a = accById.get(m.account)}
						{@const p = prio(m)}
						<li>
							<button
								class="row"
								class:unread={!m.seen}
								class:sel={selected === m.ref}
								class:important={p === 'important'}
								class:urgent={p === 'urgent'}
								class:low={p === 'low'}
								onclick={() => open(m)}
							>
								<i class="dot" style="background: {a?.color ?? 'var(--muted-2)'}" title={a?.name}></i>
								<span class="from" translate="no">{m.from.name}</span>
								<span class="date mono">{when(m.date)}</span>
								<span class="subj">
									{#if m.flagged}<span class="flag" aria-label="Destacado">★</span>{/if}<span translate="no">{m.subject}</span>
								</span>
								<span class="side">
									{#if m.attachments}<span class="clip" aria-label="Con adjuntos"><Icon name="clip" size={14} /></span>{/if}
									{#if m.label}<span class="cat">{CAT[m.label.category] ?? m.label.category}</span>{/if}
								</span>
								{#if p === 'urgent' || p === 'important'}
									<span class="why">{PRIO_LABEL[p]}{m.label?.reason ? ` · ${m.label.reason}` : ''}{m.label?.due ? ` · ${dueLabel(m.label.due)}` : ''}</span>
								{:else if m.label?.due}
									<span class="why soft">{m.label.action ?? m.label.reason} · {dueLabel(m.label.due)}</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section class="card reader" aria-label="Correo abierto">
			{#if !selected}
				<p class="muted small pad center">Elige un correo.</p>
			{:else if opening}
				<p class="muted small pad">Abriendo…</p>
			{:else if msgError}
				<div class="warn"><Icon name="warning" size={16} /><span>{msgError}</span></div>
			{:else if msg}
				{@const a = accById.get(msg.account)}
				<div class="bar">
					<button class="btn btn-icon btn-soft back" onclick={close} aria-label="Volver a la lista"><Icon name="back" /></button>
					<div class="actions">
						<button class="btn btn-sm btn-soft" onclick={() => act(msg?.flagged ? 'unflag' : 'flag')} disabled={busy}>{msg.flagged ? '★ Destacado' : '☆ Destacar'}</button>
						<button class="btn btn-sm btn-soft" onclick={() => act('unread')} disabled={busy}>No leído</button>
						<button class="btn btn-sm btn-soft" onclick={() => act('archive')} disabled={busy}><Icon name="inbox" size={15} /> Archivar</button>
						<button class="btn btn-sm btn-soft" onclick={() => act('trash')} disabled={busy} aria-label="A la papelera"><Icon name="trash" size={15} /></button>
					</div>
				</div>
				<h2 class="subject" translate="no">{msg.subject}</h2>
				<div class="meta">
					<div>
						<strong>{msg.from}</strong>
						{#if msg.fromAddress && msg.fromAddress !== msg.from}<span class="muted small">&lt;{msg.fromAddress}&gt;</span>{/if}
					</div>
					<div class="small muted">
						Para {msg.to || '—'}{msg.cc ? ` · CC ${msg.cc}` : ''}
					</div>
					<div class="small muted">
						<i class="dot" style="background: {a?.color}"></i>{a?.name} · {full(msg.date)}
					</div>
				</div>
				{@const mp = msg.label ? (msg.label.priority ?? (msg.label.important ? 'important' : 'normal')) : null}
				<div class="lab" class:imp={mp === 'important'} class:urg={mp === 'urgent'}>
					<span class="small">
						{#if msg.label}
							<strong>{mp === 'urgent' || mp === 'important' ? `${PRIO_LABEL[mp]} · ` : ''}{CAT[msg.label.category] ?? msg.label.category}</strong>{msg.label.reason
								? ` · ${msg.label.reason}`
								: ''}{msg.label.action
								? ` · ${msg.label.action}`
								: ''}{msg.label.due ? ` · hasta el ${dueLabel(msg.label.due)}` : ''}
						{:else}
							<span class="muted">Sin clasificar todavía</span>
						{/if}
					</span>
					<span class="lab-act">
						<select class="input prio-sel" aria-label="Prioridad" value={mp ?? 'normal'} onchange={(e) => setPrio(e.currentTarget.value)}>
							<option value="urgent">Urgente</option>
							<option value="important">Importante</option>
							<option value="normal">Normal</option>
							<option value="low">Sin interés</option>
						</select>
						{#if msg.fromAddress}
							<button class="btn btn-sm btn-ghost" onclick={() => rule(!msg?.label?.important)} title={msg.fromAddress}>
								{msg.label?.important ? 'Nunca de este remitente' : 'Siempre de este remitente'}
							</button>
						{/if}
					</span>
				</div>
				{#if msg.attachments.length}
					<ul class="atts">
						{#each msg.attachments as f (f.index)}
							<li>
								<a class="att" href="/api/mail/{msg.ref}/att/{f.index}" download={f.filename}>
									<Icon name="file" size={15} /><span class="fn">{f.filename}</span><span class="tiny muted">{size(f.size)}</span>
								</a>
							</li>
						{/each}
					</ul>
				{/if}
				{#if msg.remoteImages && !images}
					<div class="imgs">
						<span class="small muted">Las imágenes de fuera están bloqueadas (pueden avisar de que lo has abierto).</span>
						<button class="btn btn-sm btn-ghost" onclick={() => (images = true)}>Ver imágenes</button>
					</div>
				{/if}
				<iframe
					title="Contenido del correo"
					src="/api/mail/{msg.ref}/view{images ? '?img=1' : ''}"
					sandbox="allow-popups allow-popups-to-escape-sandbox"
					referrerpolicy="no-referrer"
				></iframe>
			{/if}
		</section>
	</div>
{/if}

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
		margin-bottom: 16px;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.search {
		flex: 0 1 380px;
	}
	.search .input {
		width: 100%;
	}
	.empty p {
		margin: 0;
	}
	/* Importante: ámbar (urgente va en rojo) */
	:global(:root) {
		--imp: #c27803;
		--imp-ink: #8a5a00;
		--imp-bg: #fff4dc;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) {
			--imp: #e0a43a;
			--imp-ink: #ffd48a;
			--imp-bg: #3a2a0c;
		}
	}
	:global(:root[data-theme='dark']) {
		--imp: #e0a43a;
		--imp-ink: #ffd48a;
		--imp-bg: #3a2a0c;
	}
	.filters {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
		margin-bottom: 14px;
	}
	.chips {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		align-items: center;
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 7px;
	}
	.n {
		font-family: var(--font-mono);
		font-size: 11px;
		background: var(--chip);
		color: var(--ink);
		border-radius: 99px;
		padding: 1px 7px;
	}
	.pill[aria-pressed='true'] .n {
		background: var(--accent);
		color: var(--on-accent);
	}
	.dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		flex: none;
	}
	.searched {
		margin: 0 0 12px;
	}
	.link {
		background: none;
		border: 0;
		color: var(--link);
		cursor: pointer;
		padding: 0;
		font: inherit;
	}
	.warn {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		background: var(--danger-bg);
		color: var(--danger-ink);
		font-size: 13px;
		margin-bottom: 12px;
	}
	.mail {
		display: grid;
		grid-template-columns: minmax(320px, 420px) 1fr;
		gap: 20px;
		height: calc(100dvh - 250px);
		min-height: 480px;
	}
	.card.list,
	.card.reader {
		padding: 8px;
		overflow: hidden;
		display: flex;
		flex-direction: column;
		min-height: 0;
	}
	.list ul {
		list-style: none;
		margin: 0;
		padding: 0;
		overflow-y: auto;
	}
	.pad {
		padding: 16px;
		margin: 0;
	}
	.center {
		margin: auto;
	}
	.row {
		width: 100%;
		display: grid;
		grid-template-columns: 8px minmax(0, 1fr) auto;
		grid-template-areas: 'dot from date' '. subj clip' '. why why';
		gap: 3px 10px;
		align-items: center;
		padding: 11px 12px;
		border: 0;
		background: none;
		text-align: left;
		color: var(--ink);
		border-radius: var(--radius-sm);
		cursor: pointer;
	}
	.row:hover {
		background: var(--card-2);
	}
	.row.sel {
		background: var(--chip);
	}
	.row .dot {
		grid-area: dot;
	}
	.from {
		grid-area: from;
		font-size: 14px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.date {
		grid-area: date;
		font-size: 11px;
		color: var(--muted);
	}
	.subj {
		grid-area: subj;
		font-size: 13px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.side {
		grid-area: clip;
		display: flex;
		align-items: center;
		gap: 6px;
		justify-self: end;
	}
	.clip {
		color: var(--muted-2);
		display: flex;
	}
	.cat {
		font-size: 10.5px;
		color: var(--muted-2);
		white-space: nowrap;
	}
	.views {
		display: flex;
		gap: 8px;
		align-items: center;
		margin: -4px 0 14px;
		overflow-x: auto;
		scrollbar-width: none;
		padding-bottom: 2px;
	}
	.views::-webkit-scrollbar {
		display: none;
	}
	.views .pill {
		flex: none;
	}
	.sep {
		width: 1px;
		height: 20px;
		background: var(--line);
		flex: none;
		margin: 0 2px;
	}
	.n.urg {
		background: var(--danger);
		color: #fff;
	}
	.n.imp {
		background: var(--imp);
		color: #fff;
	}
	.why {
		grid-area: why;
		font-size: 12px;
		color: var(--imp-ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.row.urgent .why {
		color: var(--danger-ink);
	}
	.why.soft {
		color: var(--muted);
	}
	.row.important .dot {
		box-shadow: 0 0 0 3px var(--imp-bg);
	}
	.row.urgent .dot {
		box-shadow: 0 0 0 3px var(--danger-bg);
	}
	.row.low .from,
	.row.low .subj {
		opacity: 0.7;
	}
	.lab {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px 12px;
		flex-wrap: wrap;
		padding: 8px 14px;
		border-bottom: 1px solid var(--line-soft);
	}
	.lab.imp {
		background: var(--imp-bg);
		color: var(--imp-ink);
	}
	.lab.urg {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.prio-sel {
		width: auto;
		padding: 4px 28px 4px 10px;
		font-size: 13px;
		height: 30px;
	}
	.lab-act {
		display: flex;
		gap: 4px;
		flex-wrap: wrap;
	}
	.row.unread .from {
		font-weight: 700;
	}
	.row.unread .subj {
		color: var(--ink);
	}
	.row.unread .date {
		color: var(--ink);
		font-weight: 600;
	}
	.flag {
		color: #b7791f;
		margin-right: 4px;
	}
	.list li + li .row {
		border-top: 1px solid transparent;
	}

	/* Lector */
	.reader {
		gap: 0;
	}
	.bar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 8px 0;
	}
	.back {
		visibility: hidden;
	}
	.actions {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.actions .btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.subject {
		margin: 12px 14px 8px;
		font-size: 22px;
		line-height: 1.25;
	}
	.meta {
		padding: 0 14px 12px;
		display: flex;
		flex-direction: column;
		gap: 3px;
		border-bottom: 1px solid var(--line-soft);
	}
	.meta > div {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.meta .dot {
		margin-right: 6px;
	}
	.atts {
		list-style: none;
		margin: 0;
		padding: 10px 14px;
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		border-bottom: 1px solid var(--line-soft);
	}
	.att {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 6px 10px;
		border-radius: var(--radius-sm);
		background: var(--chip);
		color: var(--ink);
		text-decoration: none;
		font-size: 13px;
		max-width: 280px;
	}
	.fn {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.imgs {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 8px 14px;
		border-bottom: 1px solid var(--line-soft);
	}
	iframe {
		flex: 1;
		width: 100%;
		border: 0;
		border-radius: var(--radius-md);
		background: #fff;
		margin-top: 8px;
		min-height: 300px;
	}

	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.search {
			flex: 1 1 100%;
		}
		.mail {
			grid-template-columns: 1fr;
			height: auto;
			min-height: 0;
		}
		.mail .reader {
			display: none;
		}
		.mail.reading .list {
			display: none;
		}
		.mail.reading .reader {
			display: flex;
		}
		.back {
			visibility: visible;
		}
		.card.list,
		.card.reader {
			padding: 6px;
			border-radius: 26px;
		}
		iframe {
			min-height: 65dvh;
		}
		.subject {
			font-size: 20px;
		}
	}
</style>
