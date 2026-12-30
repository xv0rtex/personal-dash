<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { timeAgo } from '#lib/time.ts';

	let { data } = $props();

	type Kind = 'gmail' | 'proton' | 'imap';
	let kind = $state<Kind>('gmail');
	let name = $state('');
	let email = $state('');
	let username = $state('');
	let password = $state('');
	let host = $state('');
	let port = $state(993);
	let security = $state<'tls' | 'starttls'>('tls');
	let saving = $state(false);
	let confirmDel = $state<number | null>(null);
	let editing = $state<number | null>(null);
	let newPass = $state('');

	// Orden de las cuentas (el de las pestañas de Correo): arrastrar o con las flechas
	type Acc = (typeof data.accounts)[number];
	// svelte-ignore state_referenced_locally
	let order = $state<Acc[]>([...data.accounts]);
	$effect(() => {
		order = [...data.accounts];
	});
	let dragging = $state<number | null>(null);
	async function persistOrder() {
		try {
			await api('/api/mail/accounts/order', { body: { ids: order.map((a) => a.id) } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			order = [...data.accounts];
		}
	}
	function move(i: number, dir: -1 | 1) {
		const j = i + dir;
		if (j < 0 || j >= order.length) return;
		[order[i], order[j]] = [order[j], order[i]];
		persistOrder();
	}
	function onDragOver(e: DragEvent, i: number) {
		e.preventDefault();
		if (dragging === null || dragging === i) return;
		const item = order.splice(dragging, 1)[0];
		order.splice(i, 0, item);
		dragging = i;
	}

	// Clasificación
	// Valores iniciales de la página (luego son del formulario)
	// svelte-ignore state_referenced_locally
	let ai = $state(data.classify.ai);
	// svelte-ignore state_referenced_locally
	let notify = $state(data.classify.notify);
	// svelte-ignore state_referenced_locally
	let hint = $state(data.classify.hint);
	let classifying = $state(false);
	let importantPattern = $state('');
	let neverPattern = $state('');
	const importantRules = $derived(data.rules.filter((r) => r.important));
	const neverRules = $derived(data.rules.filter((r) => !r.important));

	async function saveClassify(patch: Record<string, unknown>) {
		try {
			await api('/api/mail/settings', { method: 'PUT', body: patch });
			ui.toast('Guardado');
		} catch (e) {
			ui.error(e);
		}
	}

	let reclassifying = $state(false);
	async function reclassify() {
		reclassifying = true;
		try {
			const r = await api<{ forgotten: number }>('/api/mail/settings', { body: {} });
			ui.toast(r.forgotten ? `Reclasificando ${r.forgotten} correos (unos minutos)` : 'No había nada que reclasificar');
		} catch (e) {
			ui.error(e);
		} finally {
			reclassifying = false;
		}
	}

	async function classifyNow() {
		classifying = true;
		try {
			const r = await api<{ labeled: number; important: number }>('/api/mail/classify', { body: {} });
			ui.toast(r.labeled ? `Clasificados ${r.labeled} (${r.important} importantes)` : 'No había nada nuevo sin clasificar');
		} catch (e) {
			ui.error(e);
		} finally {
			classifying = false;
		}
	}

	async function saveRule(pattern: string, important: boolean) {
		const r = await api<{ applied: number }>('/api/mail/rules', { body: { pattern, important } });
		ui.toast(r.applied ? `Añadido (y aplicado a ${r.applied} ${r.applied === 1 ? 'correo' : 'correos'} de tu bandeja)` : 'Añadido');
		await invalidateAll();
	}

	async function addRule(e: SubmitEvent, important: boolean) {
		e.preventDefault();
		try {
			await saveRule(important ? importantPattern : neverPattern, important);
			if (important) importantPattern = '';
			else neverPattern = '';
		} catch (err) {
			ui.error(err);
		}
	}

	async function quickAdd(address: string) {
		try {
			await saveRule(address, true);
		} catch (err) {
			ui.error(err);
		}
	}

	async function delRule(id: number) {
		try {
			await api(`/api/mail/rules/${id}`, { method: 'DELETE' });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const KINDS: { id: Kind; label: string }[] = [
		{ id: 'gmail', label: 'Gmail' },
		{ id: 'proton', label: 'Proton' },
		{ id: 'imap', label: 'Otro (IMAP)' }
	];
	const KIND_LABEL: Record<string, string> = { gmail: 'Gmail', proton: 'Proton (Bridge)', imap: 'IMAP', outlook: 'Microsoft 365' };

	async function add(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		try {
			await api('/api/mail/accounts', {
				body: { kind, name: name || (kind === 'gmail' ? 'Gmail' : kind === 'proton' ? 'Proton' : ''), email, username: username || undefined, password, host, port, security }
			});
			ui.toast('Cuenta añadida: entra bien y la contraseña queda cifrada');
			name = email = username = password = host = '';
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			password = '';
			saving = false;
		}
	}

	async function del(id: number) {
		if (confirmDel !== id) {
			confirmDel = id;
			setTimeout(() => confirmDel === id && (confirmDel = null), 4000);
			return;
		}
		confirmDel = null;
		try {
			await api(`/api/mail/accounts/${id}`, { method: 'DELETE' });
			ui.toast('Cuenta quitada (y su contraseña borrada)');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function save(id: number, patch: Record<string, unknown>) {
		try {
			await api(`/api/mail/accounts/${id}`, { method: 'PUT', body: patch });
			if (patch.password) ui.toast('Contraseña cambiada');
			editing = null;
			newPass = '';
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
</script>

<svelte:head><title>Correo · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Correo</h1>
		<p>
			Las cuentas que salen juntas en <a href="/correo">Correo</a>. Las contraseñas se guardan cifradas con la clave de tu <code>.env</code> y nunca vuelven al
			navegador; los correos no se guardan en el servidor, se leen de cada cuenta cuando los abres.
		</p>
	</div>
</div>

{#if !data.encryption}
	<section class="card warn-card">
		<h2 class="card-title">Falta la clave de cifrado</h2>
		<p class="small">Antes de añadir cuentas, pon una clave en el <code>.env</code> del servidor y reinicia el dashboard:</p>
		<pre class="mono"><code>echo "ENCRYPTION_KEY=$(openssl rand -hex 32)" &gt;&gt; .env
docker compose up -d</code></pre>
		<p class="tiny muted">Guárdala también en tu gestor de contraseñas: sin ella no se pueden leer las contraseñas guardadas (tendrías que volver a ponerlas).</p>
	</section>
{/if}

<section class="card">
	<h2 class="card-title">Tus cuentas</h2>
	{#if order.length > 1}<p class="small muted order-hint">En este orden salen en Correo. Arrástralas o usa las flechas para cambiarlo.</p>{/if}
	{#if order.length}
		<ul class="rows">
			{#each order as a, i (a.id)}
				<li
					class:drag={dragging === i}
					draggable={order.length > 1 && editing !== a.id}
					ondragstart={() => (dragging = i)}
					ondragover={(e) => onDragOver(e, i)}
					ondragend={() => {
						if (dragging !== null) persistOrder();
						dragging = null;
					}}
				>
					{#if order.length > 1}
						<span class="handle" aria-hidden="true"><Icon name="drag" size={16} stroke={3} /></span>
					{/if}
					<i class="dot" style="background: {a.color}"></i>
					<div class="r-main">
						<span class="r-t">{a.name} <span class="small muted">{a.email}</span></span>
						<span class="small" class:bad={a.last_error} class:muted={!a.last_error}>
							{KIND_LABEL[a.kind]} ·
							{#if a.last_error}<Icon name="warning" size={12} /> {a.last_error}{:else if a.last_ok}conectada {timeAgo(a.last_ok)}{:else}sin conectar todavía{/if}
						</span>
						{#if editing === a.id}
							<div class="edit">
								<div class="colors">
									{#each data.colors as c}
										<button class="sw" class:on={a.color === c} style="background: {c}" aria-label="Color {c}" onclick={() => save(a.id, { color: c })}></button>
									{/each}
								</div>
								{#if a.kind === 'outlook'}
									<a class="btn btn-sm btn-soft" href="/api/mail/oauth/microsoft/start" data-sveltekit-reload>Volver a conectar con Microsoft</a>
								{:else}
									<form class="pass" onsubmit={(e) => (e.preventDefault(), save(a.id, { password: newPass }))}>
										<input class="input" type="password" placeholder="Nueva contraseña" bind:value={newPass} autocomplete="new-password" />
										<button class="btn btn-sm btn-dark" disabled={!newPass}>Cambiar</button>
									</form>
								{/if}
							</div>
						{/if}
					</div>
					<div class="r-act">
						{#if order.length > 1}
							<span class="arrows">
								<button class="arrow" aria-label="Subir {a.name}" onclick={() => move(i, -1)} disabled={i === 0}><Icon name="arrow-up" size={15} /></button>
								<button class="arrow down" aria-label="Bajar {a.name}" onclick={() => move(i, 1)} disabled={i === order.length - 1}><Icon name="arrow-up" size={15} /></button>
							</span>
						{/if}
						<button class="btn btn-sm btn-soft" onclick={() => ((editing = editing === a.id ? null : a.id), (newPass = ''))}>{editing === a.id ? 'Cerrar' : 'Editar'}</button>
						<button class="btn btn-sm" class:btn-danger={confirmDel === a.id} class:btn-soft={confirmDel !== a.id} onclick={() => del(a.id)}>
							{confirmDel === a.id ? '¿Seguro?' : 'Quitar'}
						</button>
					</div>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="small muted">Ninguna todavía.</p>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Añadir cuenta</h2>
	<div class="seg" role="group" aria-label="Tipo de cuenta">
		{#each KINDS as k}
			<button type="button" aria-pressed={kind === k.id} onclick={() => (kind = k.id)}>{k.label}</button>
		{/each}
	</div>

	{#if kind === 'gmail'}
		<ol class="steps small">
			<li>Necesitas la verificación en dos pasos activada en tu cuenta de Google.</li>
			<li>Crea una <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">contraseña de aplicación</a> (por ejemplo «Dashboard») y pégala abajo. No es tu contraseña normal y la puedes revocar cuando quieras.</li>
		</ol>
	{:else if kind === 'proton'}
		<ol class="steps small">
			<li>Inicia sesión una vez en la consola de Bridge: <code>docker compose run --rm proton-bridge init</code> → <code>login</code>.</li>
			<li>Con <code>info</code> verás el usuario y la contraseña de IMAP: son los que van aquí (no los de tu cuenta de Proton). Apúntalos y sal con <code>exit</code>.</li>
			<li>Arranca Bridge como servicio: <code>docker compose up -d proton-bridge</code> (con <code>COMPOSE_PROFILES=proton</code> en el <code>.env</code>). Con la consola abierta el dashboard no llega.</li>
			<li>El dashboard se conecta a <code>{data.bridge}</code> por la red interna de Docker.</li>
		</ol>
	{/if}

	<form onsubmit={add} class="new">
		<div class="grid">
			<div class="field">
				<label for="m-email">Correo</label>
				<input id="m-email" class="input" type="email" bind:value={email} required autocomplete="off" placeholder={kind === 'proton' ? 'tu@proton.me' : 'tu@gmail.com'} />
			</div>
			<div class="field">
				<label for="m-name">Nombre en la bandeja</label>
				<input id="m-name" class="input" bind:value={name} maxlength="40" placeholder={kind === 'gmail' ? 'Gmail' : kind === 'proton' ? 'Proton' : 'Trabajo'} />
			</div>
			{#if kind !== 'gmail'}
				<div class="field">
					<label for="m-user">Usuario IMAP <span class="muted">(si no es el correo)</span></label>
					<input id="m-user" class="input" bind:value={username} autocomplete="off" />
				</div>
			{/if}
			<div class="field">
				<label for="m-pass">{kind === 'gmail' ? 'Contraseña de aplicación' : kind === 'proton' ? 'Contraseña de Bridge' : 'Contraseña'}</label>
				<input id="m-pass" class="input" type="password" bind:value={password} required autocomplete="new-password" />
			</div>
			{#if kind === 'imap'}
				<div class="field">
					<label for="m-host">Servidor IMAP</label>
					<input id="m-host" class="input" bind:value={host} required placeholder="imap.ejemplo.com" />
				</div>
				<div class="field two">
					<div>
						<label for="m-port">Puerto</label>
						<input id="m-port" class="input" type="number" bind:value={port} min="1" max="65535" />
					</div>
					<div>
						<label for="m-sec">Seguridad</label>
						<select id="m-sec" class="input" bind:value={security}>
							<option value="tls">SSL/TLS</option>
							<option value="starttls">STARTTLS</option>
						</select>
					</div>
				</div>
			{/if}
		</div>
		<div class="row-end">
			<button class="btn btn-dark" disabled={saving || !data.encryption}><Icon name="lock" size={16} />{saving ? 'Comprobando…' : 'Comprobar y guardar'}</button>
		</div>
	</form>
</section>

<section class="card" id="microsoft">
	<h2 class="card-title">Universidad (Microsoft 365)</h2>
	{#if data.ms && data.ms !== 'ok'}
		<div class="msg bad-bg"><Icon name="warning" size={16} /><span>{data.ms}</span></div>
	{:else if data.ms === 'ok'}
		<div class="msg ok-bg"><Icon name="check" size={16} /><span>Cuenta de Microsoft conectada.</span></div>
	{/if}
	{#if data.microsoft.enabled}
		<p class="small muted">
			Inicias sesión con Microsoft (con su verificación en dos pasos) y el dashboard solo guarda un permiso para leer tu correo por IMAP, cifrado. No ve tu contraseña.
			Si tu universidad exige que un administrador apruebe la app, Microsoft te lo dirá aquí.
		</p>
		<div class="row-end">
			<a class="btn btn-dark" href="/api/mail/oauth/microsoft/start" data-sveltekit-reload><Icon name="key" size={16} />Conectar con Microsoft</a>
		</div>
	{:else}
		<p class="small muted">Para el Outlook de la uni hace falta registrar una app en Azure (gratis, una vez):</p>
		<ol class="steps small">
			<li>En <a href="https://entra.microsoft.com" target="_blank" rel="noreferrer">entra.microsoft.com</a> (con tu cuenta personal de Microsoft) › Aplicaciones › Registros de aplicaciones › Nuevo registro.</li>
			<li>Tipos de cuenta: <b>cuentas de cualquier directorio organizativo</b> (o también personales). URI de redirección, tipo <b>Web</b>: <code>{data.microsoft.redirect}</code></li>
			<li>Certificados y secretos › Nuevo secreto de cliente. Copia el <b>valor</b>.</li>
			<li>Permisos de API › Agregar › API que usa mi organización › <b>Office 365 Exchange Online</b> › Delegados › <code>IMAP.AccessAsUser.All</code>.</li>
			<li>En el <code>.env</code>: <code>MS_CLIENT_ID</code> (Id. de aplicación) y <code>MS_CLIENT_SECRET</code>, y reinicia. Aparecerá aquí el botón para conectar.</li>
		</ol>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Bandeja inteligente</h2>
	<p class="small muted lead">
		Todo lo que llega a tus cuentas se ordena solo: <b>urgente</b> (hoy o en un par de días, o hay riesgo si no haces nada), <b>importante</b>, normal o sin interés; y por
		tipo (uni, facturas, entradas y eventos, viajes, envíos, promociones…), con lo que tienes que hacer y la fecha límite si la hay.
	</p>
	<label class="opt">
		<input class="check" type="checkbox" bind:checked={ai} onchange={() => saveClassify({ ai })} disabled={!data.classify.claude} />
		<span>
			Que Claude clasifique el correo que llega
			<span class="tiny muted block">
				{#if data.classify.claude}Lo analiza Claude {data.classify.model === 'haiku' ? 'Haiku' : data.classify.model} cada 2 minutos: solo el remitente, el asunto y el principio del texto. Lo que dice el correo se trata como datos, nunca como órdenes.{:else}Necesita Claude configurado; mientras, solo valen las reglas de abajo.{/if}
			</span>
		</span>
	</label>
	<label class="opt">
		<input class="check" type="checkbox" bind:checked={notify} onchange={() => saveClassify({ notify })} />
		<span
			>Escribirme lo urgente e importante en cuanto llega <span class="tiny muted block"
				>En cuanto se clasifica y solo si está sin leer. Lo urgente, primero y también por Telegram.</span
			></span
		>
	</label>
	<div class="field">
		<label for="m-hint">Qué es importante para ti</label>
		<textarea id="m-hint" class="input" rows="4" bind:value={hint} placeholder={data.classify.defaultHint} maxlength="1500"></textarea>
		<span class="tiny muted">Vacío = lo de ejemplo. Escríbelo como se lo dirías a alguien que te lleva el correo.</span>
	</div>
	<div class="row-end gap">
		<button class="btn btn-ghost" onclick={reclassify} disabled={reclassifying || !data.accounts.length || !data.classify.claude} title="Vuelve a pasar por la IA lo de las dos últimas semanas (lo que marcaste tú no se toca)"
			>{reclassifying ? 'Un momento…' : 'Reclasificar 2 semanas'}</button
		>
		<button class="btn btn-soft" onclick={classifyNow} disabled={classifying || !data.accounts.length}>{classifying ? 'Clasificando…' : 'Clasificar ahora'}</button>
		<button class="btn btn-dark" onclick={() => saveClassify({ hint })}>Guardar</button>
	</div>
</section>

<section class="card" id="importantes">
	<h2 class="card-title">Correos importantes</h2>
	<p class="small muted">
		Lo que llegue de aquí será <b>siempre importante</b>, diga lo que diga Claude, y te avisará si tienes los avisos activados. Puede ser un correo
		(<code>ana.perez@uni.example</code>) o un dominio entero (<code>@uni.example</code>, con sus subdominios: también <code>@alumnos.uni.example</code>).
	</p>
	<form class="rule" onsubmit={(e) => addRule(e, true)}>
		<input class="input" bind:value={importantPattern} placeholder="ana.perez@uni.example o @uni.example" required autocomplete="off" />
		<button class="btn btn-dark"><Icon name="plus" size={16} />Añadir</button>
	</form>
	{#if importantRules.length}
		<ul class="chips-list">
			{#each importantRules as r (r.id)}
				<li class="chip-rule">
					<span class="mono">{r.pattern}</span>
					<button onclick={() => delRule(r.id)} aria-label="Quitar {r.pattern}"><Icon name="close" size={13} /></button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="small muted">Ninguno todavía.</p>
	{/if}
	{#if data.suggestions.length}
		<div class="sugg">
			<span class="tiny muted">Te escriben a menudo:</span>
			<div class="sugg-list">
				{#each data.suggestions as s (s.address)}
					<button class="pill" onclick={() => quickAdd(s.address)} title={s.address}>
						<Icon name="plus" size={12} />{s.name || s.address}{#if s.name && s.name !== s.address}<span class="tiny muted">{s.address}</span>{/if}
					</button>
				{/each}
			</div>
		</div>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Nunca importantes</h2>
	<p class="small muted">Para que no te avise de lo que nunca te interesa (un boletín que Claude se empeña en marcar, por ejemplo).</p>
	<form class="rule" onsubmit={(e) => addRule(e, false)}>
		<input class="input" bind:value={neverPattern} placeholder="boletin@tienda.com o @tienda.com" required autocomplete="off" />
		<button class="btn btn-soft">Añadir</button>
	</form>
	{#if neverRules.length}
		<ul class="chips-list">
			{#each neverRules as r (r.id)}
				<li class="chip-rule never">
					<span class="mono">{r.pattern}</span>
					<button onclick={() => delRule(r.id)} aria-label="Quitar {r.pattern}"><Icon name="close" size={13} /></button>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.lead {
		margin: 0 0 12px;
		line-height: 1.5;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title {
		margin: 0;
	}
	.warn-card {
		border-color: var(--danger);
	}
	pre {
		margin: 0;
		padding: 12px 14px;
		background: var(--chip);
		border-radius: var(--radius-sm);
		overflow-x: auto;
		font-size: 13px;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.rows li {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		padding: 12px 0;
		border-top: 1px solid var(--line-soft);
	}
	.rows li:first-child {
		border-top: 0;
	}
	.rows li.drag {
		opacity: 0.4;
	}
	.order-hint {
		margin: -4px 0 4px;
	}
	.handle {
		cursor: grab;
		color: var(--muted-2);
		display: grid;
		place-items: center;
		width: 18px;
		margin: 3px -4px 0 -4px;
		flex: none;
	}
	.arrows {
		display: flex;
		gap: 2px;
		margin-right: 4px;
	}
	.arrow {
		width: 30px;
		height: 30px;
		border: 0;
		background: transparent;
		color: var(--muted);
		border-radius: 8px;
		display: grid;
		place-items: center;
		cursor: pointer;
	}
	.arrow:hover:not(:disabled) {
		background: var(--chip);
		color: var(--ink);
	}
	.arrow:disabled {
		opacity: 0.3;
		cursor: default;
	}
	.arrow.down :global(svg) {
		transform: rotate(180deg);
	}
	.dot {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		margin-top: 6px;
		flex: none;
	}
	.r-main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.r-t {
		font-weight: 600;
	}
	.r-act {
		display: flex;
		gap: 6px;
	}
	.bad {
		color: var(--danger-ink);
	}
	.edit {
		display: flex;
		gap: 16px;
		flex-wrap: wrap;
		align-items: center;
		margin-top: 8px;
	}
	.colors {
		display: flex;
		gap: 6px;
	}
	.sw {
		width: 22px;
		height: 22px;
		border-radius: 50%;
		border: 2px solid var(--card);
		outline: 1px solid var(--line);
		cursor: pointer;
	}
	.sw.on {
		outline: 2px solid var(--ink);
	}
	.pass {
		display: flex;
		gap: 6px;
	}
	.steps {
		margin: 0;
		padding-left: 20px;
		color: var(--muted);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.new {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.grid {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px 16px;
	}
	.two {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.two > div {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	.row-end.gap {
		gap: 8px;
	}
	.msg {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		padding: 10px 14px;
		border-radius: var(--radius-md);
		font-size: 14px;
	}
	.bad-bg {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.ok-bg {
		background: var(--chip);
		color: var(--ok);
	}
	.opt {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		cursor: pointer;
	}
	.opt > span {
		flex: 1;
		min-width: 0;
	}
	.block {
		display: block;
		margin-top: 2px;
	}
	.rule {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 8px;
	}
	.rule .btn {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.chips-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip-rule {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px 6px 5px 12px;
		border-radius: 99px;
		background: var(--danger-bg);
		color: var(--danger-ink);
		font-size: 13px;
	}
	.chip-rule.never {
		background: var(--chip);
		color: var(--muted);
	}
	.chip-rule button {
		border: 0;
		background: none;
		color: inherit;
		display: grid;
		place-items: center;
		padding: 3px;
		border-radius: 50%;
		cursor: pointer;
	}
	.chip-rule button:hover {
		background: rgb(0 0 0 / 0.08);
	}
	.sugg {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding-top: 4px;
		border-top: 1px solid var(--line-soft);
	}
	.sugg-list {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.sugg-list .pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.row-end .btn {
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	@media (max-width: 700px) {
		.grid,
		.rule {
			grid-template-columns: 1fr;
		}
		.rows li {
			flex-wrap: wrap;
		}
		.r-act {
			width: 100%;
			justify-content: flex-end;
		}
	}
</style>
