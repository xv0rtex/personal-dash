<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import type { PrinterStatus, Ticket, TicketKind } from '#lib/server/printer.ts';

	let { status: initial, lists = [] }: { status: PrinterStatus; lists?: { id: string; name: string }[] } = $props();

	// svelte-ignore state_referenced_locally
	let status = $state(initial);
	type Kind = Exclude<TicketKind, 'proyecto'> | 'libre';
	const KINDS: { id: Kind; label: string; hint: string; icon: string }[] = [
		{ id: 'dia', label: 'Mi día', hint: 'Agenda, lo que vence hoy y hábitos', icon: 'sun' },
		{ id: 'resumen', label: 'Resumen', hint: 'El resumen del día de Claude', icon: 'sparkle' },
		{ id: 'tareas', label: 'Recordatorios', hint: 'Lo pendiente, con casillas', icon: 'check' },
		{ id: 'habitos', label: 'Hábitos', hint: 'Lo que te falta hoy y tus rachas', icon: 'habit' },
		{ id: 'proyectos', label: 'Proyectos', hint: 'Los que están en marcha y su siguiente paso', icon: 'folder' },
		{ id: 'semana', label: 'Semana', hint: 'La agenda de los próximos 7 días', icon: 'calendar' },
		{ id: 'libre', label: 'Escribir uno', hint: 'Una nota o una lista a mano', icon: 'edit' }
	];

	let kind = $state<Kind>('dia');
	let list = $state('');
	let built = $state<Ticket | null>(null);
	let loading = $state(false);
	let err = $state('');
	let printing = $state(false);
	let forzar = $state(false);
	// La vista previa del papel, solo si la pides
	let preview = $state(false);
	let free = $state({ titulo: '', cabecera: '', mensaje: '', tareas: '', qr: '' });

	const freeTicket = $derived<Ticket>({
		titulo: free.titulo,
		cabecera: free.cabecera,
		mensaje: free.mensaje,
		tareas: free.tareas
			.split('\n')
			.map((s) => s.trim())
			.filter(Boolean),
		qr: free.qr
	});
	const ticket = $derived(kind === 'libre' ? freeTicket : built);
	const blank = (t: Ticket | null) => !t || (!t.mensaje?.trim() && !t.tareas?.length);
	// Sin vista previa, lo de cada tipo lo prepara el servidor al imprimir
	const empty = $derived(kind === 'libre' ? blank(freeTicket) : preview && !loading && !err ? blank(built) : false);

	let seq = 0;
	async function load() {
		if (kind === 'libre') return;
		const my = ++seq;
		loading = true;
		err = '';
		try {
			const q = new URLSearchParams({ kind });
			if (kind === 'tareas' && list) q.set('list', list);
			const r = await api<{ ticket: Ticket }>(`/api/printer?${q}`);
			if (my === seq) built = r.ticket;
		} catch (e) {
			if (my === seq) {
				built = null;
				err = e instanceof Error ? e.message : String(e);
			}
		} finally {
			if (my === seq) loading = false;
		}
	}

	$effect(() => {
		kind;
		list;
		if (preview) load();
	});

	async function edit() {
		if (!built) await load();
		if (!built) return;
		free = {
			titulo: built.titulo ?? '',
			cabecera: built.cabecera ?? '',
			mensaje: built.mensaje ?? '',
			tareas: (built.tareas ?? []).join('\n'),
			qr: built.qr ?? ''
		};
		kind = 'libre';
	}

	async function print() {
		if (empty || printing) return;
		printing = true;
		try {
			const body =
				kind === 'libre'
					? { ticket: freeTicket, forzar }
					: { kind, list: kind === 'tareas' && list ? list : undefined, forzar };
			await api('/api/printer', { body });
			ui.toast(status.silent && !forzar ? 'Enviado, pero está en silencio: no saldrá' : 'Ticket enviado a la impresora');
		} catch (e) {
			ui.error(e);
		} finally {
			printing = false;
		}
	}

	async function toggleSilence() {
		try {
			status = (await api<{ status: PrinterStatus }>('/api/printer', { body: { silence: !status.silent } })).status;
			forzar = false;
		} catch (e) {
			ui.error(e);
		}
	}

	// Lo que sale arriba en el papel: «21:46 · JUE 05/11/2026»
	const stamp = () => {
		const d = new Date();
		const wd = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'][d.getDay()];
		const p = (n: number) => String(n).padStart(2, '0');
		return `${p(d.getHours())}:${p(d.getMinutes())} · ${wd} ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
	};
	const plain = (s?: string) => (s ?? '').replace(/\*\*(.+?)\*\*/g, '$1');

	// Un QR de mentira para la vista previa (el de verdad lo hace HA): las 3 esquinas y módulos según el texto
	function fakeQr(text: string): string {
		let h = 2166136261;
		for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
		const N = 21;
		const finder = (x: number, y: number) => x < 8 && y < 8 ? [x, y] : x >= N - 8 && y < 8 ? [x - (N - 7), y] : x < 8 && y >= N - 8 ? [x, y - (N - 7)] : null;
		let d = '';
		for (let y = 0; y < N; y++)
			for (let x = 0; x < N; x++) {
				const f = finder(x, y);
				let on: boolean;
				if (f) {
					const [a, b] = f;
					if (a > 6 || b > 6 || a < 0 || b < 0) on = false;
					else on = a === 0 || a === 6 || b === 0 || b === 6 || (a >= 2 && a <= 4 && b >= 2 && b <= 4);
				} else {
					h = Math.imul(h ^ (x * 31 + y), 2654435761) >>> 0;
					on = (h & 7) < 3;
				}
				if (on) d += `M${x} ${y}h1v1h-1z`;
			}
		return d;
	}
</script>

<section class="card printer" aria-label="Impresora de tickets">
	<div class="card-head">
		<h2 class="card-title"><Icon name="printer" size={18} />Impresora</h2>
		{#if status.silent !== null}
			<button class="pill" class:active={status.silent} aria-pressed={status.silent} onclick={toggleSilence} title="Con el silencio puesto no imprime nada (salvo lo que fuerces)">
				<Icon name={status.silent ? 'bell-off' : 'bell'} size={14} />{status.silent ? 'En silencio' : 'Silencio'}
			</button>
		{/if}
	</div>

	<div class="kinds" role="radiogroup" aria-label="Qué imprimir">
		{#each KINDS as k}
			<button class="kind" role="radio" aria-checked={kind === k.id} title={k.hint} onclick={() => (kind = k.id)}>
				<Icon name={k.icon} size={15} />{k.label}
			</button>
		{/each}
	</div>

	{#if kind === 'tareas' && lists.length > 1}
		<div class="field">
			<label for="pr-list">Lista</label>
			<select id="pr-list" class="input" bind:value={list}>
				<option value="">Todas</option>
				{#each lists as l}<option value={l.id}>{l.name}</option>{/each}
			</select>
		</div>
	{/if}

	{#if kind === 'libre'}
		<div class="form">
			<div class="row2">
				<div class="field">
					<label for="pr-t">Título</label>
					<input id="pr-t" class="input" maxlength="80" bind:value={free.titulo} placeholder="Opcional" />
				</div>
				<div class="field">
					<label for="pr-c">Cabecera</label>
					<input id="pr-c" class="input" maxlength="30" bind:value={free.cabecera} placeholder="casa, compra…" />
				</div>
			</div>
			<div class="field">
				<label for="pr-m">Mensaje</label>
				<textarea id="pr-m" class="input" rows="3" maxlength="1500" bind:value={free.mensaje} placeholder="Lo que quieras que salga"></textarea>
			</div>
			<div class="field">
				<label for="pr-l">Lista con casillas · una por línea</label>
				<textarea id="pr-l" class="input" rows="3" bind:value={free.tareas} placeholder={'Pan\nHuevos\nRevisar backups'}></textarea>
			</div>
			<div class="field">
				<label for="pr-q">QR · enlace o texto</label>
				<input id="pr-q" class="input" maxlength="300" bind:value={free.qr} placeholder="https://…" />
			</div>
		</div>
	{/if}

	{#if preview}
		<div class="paper-wrap">
			{#if loading && kind !== 'libre'}
				<div class="paper ghost" aria-label="Preparando el ticket"><span></span><span></span><span class="short"></span></div>
			{:else if err && kind !== 'libre'}
				<p class="small err">{err} <button class="link" onclick={load}>Reintentar</button></p>
			{:else if ticket && !blank(ticket)}
				<div class="paper" aria-label="Así saldrá el ticket">
					<div class="stamp">{stamp()}</div>
					{#if ticket.cabecera}<div class="cab">[ {ticket.cabecera.toUpperCase()} ]</div>{/if}
					{#if ticket.titulo}<div class="tit">{ticket.titulo}</div>{/if}
					{#if ticket.mensaje}<div class="msg">{plain(ticket.mensaje)}</div>{/if}
					{#if ticket.tareas?.length}
						<ul>
							{#each ticket.tareas as t}<li>{t}</li>{/each}
						</ul>
					{/if}
					{#if ticket.qr}
						<svg class="qr" viewBox="-1 -1 23 23" role="img" aria-label="QR: {ticket.qr}"><path d={fakeQr(ticket.qr)} fill="currentColor" /></svg>
						<div class="qr-t">{ticket.qr}</div>
					{/if}
					<div class="foot">— dashboard —</div>
				</div>
			{:else}
				<p class="small muted center">{kind === 'libre' ? 'Escribe un mensaje o una lista y aquí verás cómo sale.' : 'Nada que imprimir.'}</p>
			{/if}
		</div>
	{/if}

	<div class="actions">
		<button class="btn btn-ghost btn-sm" aria-expanded={preview} onclick={() => (preview = !preview)}>
			<Icon name={preview ? 'eye-off' : 'eye'} size={14} />{preview ? 'Ocultar' : 'Ver cómo sale'}
		</button>
		{#if kind !== 'libre'}
			<button class="btn btn-ghost btn-sm" onclick={edit} disabled={loading}><Icon name="edit" size={14} />Editar antes</button>
			{#if preview && built && !loading}
				<button class="btn btn-ghost btn-sm" onclick={load} aria-label="Volver a generar"><Icon name="refresh" size={14} /></button>
			{/if}
		{/if}
		<span class="grow"></span>
		{#if status.silent}
			<label class="force"><input type="checkbox" class="check" bind:checked={forzar} />Forzar</label>
		{/if}
		<button class="btn btn-dark btn-sm" disabled={empty || (preview && loading) || printing} onclick={print}>
			<Icon name="printer" size={15} />{printing ? 'Enviando…' : 'Imprimir'}
		</button>
	</div>
</section>

<style>
	.card-title {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.printer {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.printer .card-head {
		margin-bottom: 0;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.kind {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		border: 0;
		background: var(--chip);
		color: var(--ink);
		border-radius: 999px;
		padding: 7px 13px;
		font-size: 13px;
		font-weight: 500;
		white-space: nowrap;
		cursor: pointer;
	}
	.kind:hover {
		background: var(--line);
	}
	.kind[aria-checked='true'] {
		background: var(--ink);
		color: var(--bg);
	}
	.field {
		max-width: 320px;
	}
	.form .field {
		max-width: none;
	}
	.form {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.row2 {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.paper-wrap {
		background: var(--chip);
		border-radius: var(--radius-lg);
		padding: 18px 12px;
		display: grid;
		place-items: center;
		min-height: 160px;
	}
	/* el papel térmico: 384 px de ancho, unos 30 caracteres por línea */
	.paper {
		width: min(100%, 31ch);
		box-sizing: content-box;
		padding: 14px 14px 18px;
		background: #fffef9;
		color: #1b1b1b;
		font-family: var(--font-mono);
		font-size: 12.5px;
		line-height: 1.45;
		box-shadow: 0 10px 24px -14px rgb(0 0 0 / 0.45);
		/* borde de corte en zigzag abajo */
		--z: 6px;
		mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / calc(2 * var(--z)) 100%;
		padding-bottom: calc(18px + var(--z));
		overflow-wrap: anywhere;
	}
	.stamp {
		text-align: center;
		font-size: 11px;
		color: #555;
		border-bottom: 1px dashed #bbb;
		padding-bottom: 6px;
		margin-bottom: 8px;
	}
	.cab {
		text-align: center;
		font-size: 11px;
		letter-spacing: 0.06em;
		margin-bottom: 4px;
	}
	.tit {
		font-weight: 700;
		font-size: 16px;
		line-height: 1.25;
		margin-bottom: 6px;
	}
	.msg {
		white-space: pre-wrap;
	}
	ul {
		list-style: none;
		margin: 8px 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	li {
		padding-left: 2ch;
		text-indent: -2ch;
	}
	li::before {
		content: '☐ ';
	}
	.qr {
		display: block;
		margin: 10px auto 0;
		width: 84px;
		height: 84px;
		color: #1b1b1b;
		shape-rendering: crispEdges;
	}
	.qr-t {
		text-align: center;
		font-size: 10px;
		color: #777;
		margin-top: 4px;
	}
	.foot {
		text-align: center;
		font-size: 11px;
		color: #777;
		margin-top: 10px;
	}
	.ghost {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-height: 110px;
	}
	.ghost span {
		height: 10px;
		border-radius: 4px;
		background: linear-gradient(90deg, #eee, #f7f7f2, #eee);
		background-size: 200% 100%;
		animation: sh 1.2s infinite linear;
	}
	.ghost .short {
		width: 60%;
	}
	@keyframes sh {
		from {
			background-position: 200% 0;
		}
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.ghost span {
			animation: none;
		}
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.grow {
		flex: 1;
	}
	.force {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	.force .check {
		width: 18px;
		height: 18px;
	}
	.err {
		color: var(--danger-ink);
		margin: 0;
		text-align: center;
	}
	.center {
		text-align: center;
		margin: 0;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.btn:disabled {
		opacity: 0.5;
	}
	@media (max-width: 899px) {
		/* en el móvil: fila de opciones que se desliza */
		.kinds {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
			margin: 0 -24px;
			padding: 0 24px;
		}
		.kinds::-webkit-scrollbar {
			display: none;
		}
		.kind {
			flex: 0 0 auto;
		}
		.row2 {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
