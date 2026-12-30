<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { timeAgo } from '#lib/time.ts';
	import type { ServiceView } from '#lib/server/services.ts';

	let { services: initial, canTelegram, canCall }: { services: ServiceView[]; canTelegram: boolean; canCall: boolean } = $props();

	let list = $state<ServiceView[]>([]);
	$effect.pre(() => {
		list = initial;
	});

	let adding = $state(false);
	let form = $state({ name: '', url: '', notify_telegram: true, call_phone: false });
	let saving = $state(false);
	let checking = $state(false);
	let editing = $state<number | null>(null);
	let edit = $state({ name: '', url: '' });
	let confirmDel = $state<number | null>(null);
	let now = $state(Date.now());

	const down = $derived(list.filter((s) => s.status === 'down'));
	const host = (u: string) => {
		try {
			const x = new URL(u);
			return x.host + (x.pathname !== '/' ? x.pathname : '');
		} catch {
			return u;
		}
	};
	const stateText = (s: ServiceView) =>
		s.status === 'down'
			? `Caído${s.last_change_at ? ` hace ${timeAgo(s.last_change_at, now)}` : ''}`
			: s.status === 'up'
				? s.fails
					? 'Ha fallado una vez, confirmando…'
					: `${s.last_ms} ms`
				: 'Sin comprobar';

	// Se refresca sola cada minuto mientras la tienes abierta
	$effect(() => {
		const t = setInterval(async () => {
			now = Date.now();
			if (document.hidden) return;
			try {
				list = await api<ServiceView[]>('/api/services');
			} catch {
				/* la próxima */
			}
		}, 60_000);
		return () => clearInterval(t);
	});

	async function add(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		try {
			const s = await api<ServiceView>('/api/services', { body: form });
			list = [...list, s];
			ui.toast(s.status === 'down' ? `${s.name} añadido, pero ahora mismo no responde` : `${s.name} añadido`);
			form = { name: '', url: '', notify_telegram: true, call_phone: false };
			adding = false;
		} catch (err) {
			ui.error(err);
		} finally {
			saving = false;
		}
	}

	async function patch(id: number, changes: Partial<{ name: string; url: string; notify_telegram: boolean; call_phone: boolean }>) {
		try {
			const s = await api<ServiceView>('/api/services', { method: 'PATCH', body: { id, ...changes } });
			list = list.map((x) => (x.id === id ? s : x));
			return true;
		} catch (err) {
			ui.error(err);
			return false;
		}
	}

	function startEdit(s: ServiceView) {
		editing = s.id;
		edit = { name: s.name, url: s.url };
	}

	async function saveEdit(e: SubmitEvent, id: number) {
		e.preventDefault();
		if (await patch(id, edit)) editing = null;
	}

	async function remove(s: ServiceView) {
		if (confirmDel !== s.id) {
			confirmDel = s.id;
			setTimeout(() => confirmDel === s.id && (confirmDel = null), 4000);
			return;
		}
		confirmDel = null;
		try {
			await api('/api/services', { method: 'DELETE', body: { id: s.id } });
			list = list.filter((x) => x.id !== s.id);
			ui.toast(`${s.name} quitado`);
		} catch (err) {
			ui.error(err);
		}
	}

	async function checkNow() {
		checking = true;
		try {
			list = await api<ServiceView[]>('/api/services/check', { body: {} });
			now = Date.now();
			const d = list.filter((s) => s.status === 'down').length;
			ui.toast(d ? `${d} sin responder` : 'Todos responden');
		} catch (err) {
			ui.error(err);
		} finally {
			checking = false;
		}
	}
</script>

<section class="card svc" id="servicios" aria-label="Servicios desplegados">
	<div class="card-head">
		<h2 class="card-title">Servicios desplegados</h2>
		<div class="head-r">
			{#if list.length}
				{#if down.length}
					<span class="badge badge-danger">{down.length} {down.length === 1 ? 'caído' : 'caídos'}</span>
				{:else if list.some((s) => s.status === 'up')}
					<span class="badge ok">Todo responde</span>
				{/if}
				<button class="btn btn-sm btn-soft" onclick={checkNow} disabled={checking} aria-label="Comprobar ahora">
					<span class:spin={checking}><Icon name="refresh" size={14} /></span>{checking ? 'Comprobando…' : 'Comprobar'}
				</button>
			{/if}
			<button class="btn btn-sm btn-dark" onclick={() => (adding = !adding)} aria-expanded={adding}>
				<Icon name={adding ? 'close' : 'plus'} size={14} />{adding ? 'Cerrar' : 'Añadir'}
			</button>
		</div>
	</div>

	{#if adding}
		<form class="add" onsubmit={add}>
			<div class="fields">
				<div class="field">
					<label for="svc-url">URL</label>
					<input id="svc-url" class="input" bind:value={form.url} placeholder="https://nube.example.com" required autocomplete="off" inputmode="url" />
				</div>
				<div class="field">
					<label for="svc-name">Nombre <span class="muted">(opcional)</span></label>
					<input id="svc-name" class="input" bind:value={form.name} placeholder="Nextcloud" maxlength="60" autocomplete="off" />
				</div>
			</div>
			<div class="opts">
				<span class="label">Si se cae</span>
				<label class="opt" title={canTelegram ? '' : 'Telegram no está configurado: el aviso irá por los canales que tengas'}>
					<input type="checkbox" class="check" bind:checked={form.notify_telegram} />Avisar por Telegram
				</label>
				<label class="opt" class:off={!canCall} title={canCall ? '' : 'Las llamadas no están configuradas (VOICE_URL y VOICE_SECRET)'}>
					<input type="checkbox" class="check" bind:checked={form.call_phone} disabled={!canCall} />Llamarme por teléfono
				</label>
				<button class="btn btn-dark add-btn" disabled={saving || !form.url.trim()}>{saving ? 'Comprobando…' : 'Añadir'}</button>
			</div>
		</form>
	{/if}

	{#if list.length}
		<ul class="rows">
			{#each list as s (s.id)}
				<li class:is-down={s.status === 'down'}>
					<span class="st {s.status}" class:warn={s.status === 'up' && s.fails > 0} title={stateText(s)}></span>
					{#if editing === s.id}
						<form class="edit" onsubmit={(e) => saveEdit(e, s.id)}>
							<input class="input" bind:value={edit.name} maxlength="60" aria-label="Nombre" />
							<input class="input" bind:value={edit.url} aria-label="URL" required />
							<div class="edit-b">
								<button class="btn btn-sm btn-dark">Guardar</button>
								<button type="button" class="btn btn-sm btn-soft" onclick={() => (editing = null)}>Cancelar</button>
							</div>
						</form>
					{:else}
						<div class="main">
							<span class="name" translate="no">{s.name}</span>
							<a class="url mono" href={s.url} target="_blank" rel="noopener noreferrer">{host(s.url)}<Icon name="external" size={11} /></a>
						</div>
						<div class="state">
							<span class="now" class:bad={s.status === 'down'}>{stateText(s)}</span>
							{#if s.status === 'down' && s.last_error}<span class="tiny why">{s.last_error}</span>{/if}
							<div class="strip" aria-label="Últimas comprobaciones" title={s.last_checked_at ? `Última comprobación hace ${timeAgo(s.last_checked_at, now)}` : ''}>
								{#each s.recent as ok, i (i)}
									<span class={ok === null ? 'n' : ok ? 'g' : 'b'}></span>
								{/each}
							</div>
							{#if s.uptime24 !== null}<span class="tiny muted">{s.uptime24}% en 24 h</span>{/if}
						</div>
						<div class="alerts">
							<label class="opt sm">
								<input type="checkbox" class="check" checked={s.notify_telegram} onchange={(e) => patch(s.id, { notify_telegram: e.currentTarget.checked })} />Telegram
							</label>
							<label class="opt sm" class:off={!canCall && !s.call_phone} title={canCall ? '' : 'Las llamadas no están configuradas'}>
								<input type="checkbox" class="check" checked={s.call_phone} disabled={!canCall && !s.call_phone} onchange={(e) => patch(s.id, { call_phone: e.currentTarget.checked })} />Llamarme
							</label>
						</div>
						<div class="acts">
							<button class="btn btn-sm btn-ghost btn-icon" onclick={() => startEdit(s)} aria-label="Editar {s.name}"><Icon name="edit" size={15} /></button>
							<button
								class="btn btn-sm btn-icon"
								class:btn-ghost={confirmDel !== s.id}
								class:btn-danger={confirmDel === s.id}
								onclick={() => remove(s)}
								aria-label={confirmDel === s.id ? `Confirmar: quitar ${s.name}` : `Quitar ${s.name}`}
								title={confirmDel === s.id ? 'Pulsa otra vez para quitarlo' : 'Quitar'}><Icon name="trash" size={15} /></button
							>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{:else if !adding}
		<p class="small muted empty">Añade las URLs de lo que tienes desplegado (Nextcloud, Jellyfin, tu web…) y te aviso si alguna deja de responder.</p>
	{/if}

	<p class="foot tiny muted">
		Se comprueban cada minuto. Cuenta como caído si no responde en 10 s, falla la conexión o devuelve 404 o un error 5xx, dos veces seguidas. Un 401/403 (pide login) cuenta como que funciona.
		Avisa una vez al caer y otra cuando vuelve.
	</p>
</section>

<style>
	.svc {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.head-r {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: flex-end;
	}
	.badge.ok {
		background: var(--accent);
		color: var(--on-accent);
	}
	.spin {
		display: inline-flex;
		animation: spin 0.9s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.add {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding: 14px;
		border-radius: var(--radius-md);
		background: var(--chip);
	}
	.add .input {
		background: var(--card);
	}
	.fields {
		display: grid;
		grid-template-columns: 2fr 1fr;
		gap: 10px;
	}
	.opts {
		display: flex;
		align-items: center;
		gap: 16px;
		flex-wrap: wrap;
	}
	.opts .label {
		font-size: 13px;
		color: var(--muted);
	}
	.add-btn {
		margin-left: auto;
	}
	.opt {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		cursor: pointer;
		user-select: none;
	}
	.opt.sm {
		font-size: 13px;
		gap: 6px;
	}
	.opt.sm .check {
		width: 18px;
		height: 18px;
	}
	.opt.off {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.rows li {
		display: grid;
		grid-template-columns: 10px minmax(0, 1.3fr) minmax(0, 1.2fr) auto auto;
		align-items: center;
		gap: 14px;
		padding: 12px 0;
		border-top: 1px solid var(--line-soft);
	}
	.rows li:first-child {
		border-top: 0;
	}
	.st {
		width: 10px;
		height: 10px;
		border-radius: 99px;
		background: var(--muted-2, var(--dash));
	}
	.st.up {
		background: var(--ok);
	}
	.st.up.warn {
		background: #f2a33c;
	}
	.st.down {
		background: var(--danger);
		box-shadow: 0 0 0 4px var(--danger-bg);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.name {
		font-size: 14.5px;
		font-weight: 500;
	}
	.url {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		color: var(--muted);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.url:hover {
		color: var(--ink);
	}
	.state {
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	.now {
		font-size: 13px;
	}
	.now.bad {
		color: var(--danger-ink);
		font-weight: 500;
	}
	.why {
		color: var(--danger-ink);
	}
	.strip {
		display: flex;
		gap: 2px;
		height: 14px;
		max-width: 220px;
	}
	.strip span {
		flex: 1;
		border-radius: 2px;
		background: var(--line);
	}
	.strip .g {
		background: var(--ok);
		opacity: 0.75;
	}
	.strip .b {
		background: var(--danger);
	}
	.alerts {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.acts {
		display: flex;
		gap: 2px;
	}
	.acts .btn-icon {
		width: 36px;
	}
	.edit {
		grid-column: 2 / -1;
		display: grid;
		grid-template-columns: 1fr 2fr auto;
		gap: 8px;
		align-items: center;
	}
	.edit-b {
		display: flex;
		gap: 6px;
	}
	.empty {
		margin: 0;
	}
	.foot {
		margin: 0;
	}
	@media (max-width: 899px) {
		.fields {
			grid-template-columns: 1fr;
		}
		.add-btn {
			margin-left: 0;
			width: 100%;
		}
		.rows li {
			grid-template-columns: 10px minmax(0, 1fr) auto;
			grid-template-areas:
				'dot main acts'
				'. state state'
				'. alerts alerts';
			row-gap: 8px;
		}
		.st {
			grid-area: dot;
		}
		.main {
			grid-area: main;
		}
		.state {
			grid-area: state;
		}
		.alerts {
			grid-area: alerts;
			flex-direction: row;
			gap: 18px;
		}
		.acts {
			grid-area: acts;
		}
		.edit {
			grid-column: 2 / -1;
			grid-template-columns: 1fr;
		}
	}
</style>
