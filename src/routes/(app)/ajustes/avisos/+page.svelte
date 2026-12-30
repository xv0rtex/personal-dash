<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import ReminderLists from '#lib/components/ReminderLists.svelte';
	import { api } from '#lib/api.ts';
	import { pushState, subscribePush, testDevices, unsubscribePush, type PushState, type PushTest } from '#lib/push-client.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();

	let channels = $state<string[]>([]);
	let hour = $state('09:00');
	let enabled = $state(true);
	let watched = $state<string[] | null>(null);
	let dirty = $state(false);
	let testing = $state(false);

	$effect(() => {
		channels = [...data.active];
		hour = data.hour;
		enabled = data.enabled;
		watched = data.watched ? [...data.watched] : null;
		dirty = false;
	});

	const isWatched = (id: string) => watched === null || watched.includes(id);
	function toggleList(id: string) {
		const all = data.lists.map((l) => l.id);
		const cur = watched ?? all;
		const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
		watched = next.length === all.length ? null : next;
		dirty = true;
	}
	const CH: Record<string, string> = { app: 'la app', telegram: 'Telegram', ha: 'Home Assistant', speaker: 'el altavoz de casa' };
	async function toggleChannel(c: string) {
		channels = channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c];
		try {
			await api('/api/notify', { method: 'PUT', body: { channels } });
			ui.toast(channels.includes(c) ? `Avisos por ${CH[c] ?? c} activados` : 'Canal desactivado');
		} catch (e) {
			ui.error(e);
		}
	}

	async function save() {
		try {
			await api('/api/notify', { method: 'PUT', body: { channels, hour, enabled, lists: watched } });
			ui.toast('Avisos guardados');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function test() {
		testing = true;
		try {
			if (dirty) await save();
			// La app va aparte: dice dispositivo por dispositivo si ha llegado
			const others = channels.some((c) => c !== 'app');
			if (channels.includes('app')) await testPush();
			else if (push === 'off') ui.toast('A este dispositivo no le va a llegar: pulsa antes «Activar aquí»');
			if (!others) return;
			const r = await api<{ sent: string[] }>('/api/notify', { body: {} });
			ui.toast(r.sent.length ? `Prueba enviada por ${r.sent.map((s) => CH[s] ?? s).join(' y ')}` : 'No ha salido por ningún canal (¿hora de silencio en el altavoz?)');
		} catch (e) {
			ui.error(e);
		} finally {
			testing = false;
		}
	}

	// ---- Notificaciones de la app (Web Push) ----
	let push = $state<PushState>('loading');
	let pushBusy = $state(false);
	let myEndpoint = $state<string | null>(null);
	$effect(() => {
		pushState(data.push.devices.map((d) => d.endpoint), data.push.publicKey).then((r) => {
			push = r.state;
			myEndpoint = r.endpoint;
		});
	});
	async function enablePush(fresh = false) {
		pushBusy = true;
		try {
			push = await subscribePush(data.push.publicKey ?? '', fresh);
			if (push !== 'on') return;
			ui.toast('Activadas. Te mando una de prueba');
			await invalidateAll();
			await testPush();
		} catch (e) {
			ui.error(e);
		} finally {
			pushBusy = false;
		}
	}
	async function disablePush() {
		pushBusy = true;
		try {
			await unsubscribePush();
			ui.toast('Notificaciones quitadas de este dispositivo');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			pushBusy = false;
		}
	}
	async function removeDevice(id: number) {
		try {
			await api('/api/webpush', { method: 'DELETE', body: { id } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	let pushTesting = $state(false);
	let results = $state<PushTest[]>([]);
	const mine = $derived(results.find((r) => r.endpoint === myEndpoint && r.state !== 'received'));
	async function testPush() {
		pushTesting = true;
		results = [];
		try {
			results = await testDevices();
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			pushTesting = false;
		}
	}
	const ago = (t: number) => new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(t);

	// ---- Horas de silencio ----
	let quiet = $state({ enabled: true, from: '00:00', to: '08:00' });
	$effect(() => {
		quiet = { ...data.quiet };
	});
	async function saveQuiet() {
		try {
			await api('/api/notify', { method: 'PUT', body: { quiet } });
			ui.toast(quiet.enabled ? 'Horas de silencio guardadas' : 'Sin horas de silencio');
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Pantalla bloqueada (Live Activity por la app de Home Assistant) ----
	let liveBusy = $state(false);
	async function saveLive(body: Record<string, boolean>) {
		try {
			await api('/api/live', { method: 'PUT', body });
			ui.toast('Guardado');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	async function testLive() {
		liveBusy = true;
		try {
			await api('/api/live', { body: {} });
			ui.toast('Mandada. Bloquea el iPhone: dura dos minutos y se quita sola');
		} catch (e) {
			ui.error(e);
		} finally {
			liveBusy = false;
		}
	}

	// ---- Altavoz de casa (Echo) ----
	let spk = $state({ entities: [] as string[], mode: 'announce', quietFrom: '23:00', quietTo: '08:30' });
	let spkDirty = $state(false);
	let spkTesting = $state(false);
	$effect(() => {
		spk = { entities: [...data.speaker.entities], mode: data.speaker.mode, quietFrom: data.speaker.quietFrom, quietTo: data.speaker.quietTo };
		spkDirty = false;
	});
	function toggleSpeaker(id: string) {
		spk.entities = spk.entities.includes(id) ? spk.entities.filter((x) => x !== id) : [...spk.entities, id];
		spkDirty = true;
	}
	async function saveSpeaker() {
		try {
			await api('/api/speaker', { method: 'PUT', body: spk });
			ui.toast(spk.entities.length ? 'Altavoz guardado' : 'Sin altavoz');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	async function testSpeaker() {
		spkTesting = true;
		try {
			if (spkDirty) await saveSpeaker();
			await api('/api/speaker', { body: {} });
			ui.toast('Mandado: debería sonar en unos segundos');
		} catch (e) {
			ui.error(e);
		} finally {
			spkTesting = false;
		}
	}
</script>

<svelte:head><title>Avisos · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Avisos</h1>
		<p>Lo que te llega al móvil (o te dice el altavoz de casa): recordatorios con fecha, cuándo salir y hábitos pendientes. Cada aviso trae botones para marcarlo hecho o posponerlo sin abrir nada.</p>
	</div>
	<a class="btn btn-soft btn-sm" href="/avisos"><Icon name="inbox" size={14} />Ver la bandeja</a>
</div>

<section class="card">
	<h2 class="card-title">Por dónde</h2>
	<p class="small muted lead">
		Con las notificaciones de la app activadas, te llega todo ahí. Por Telegram, además, solo lo crítico: seguridad, algo caído, un disco en peligro y correo urgente. Si la app falla, el aviso te llega por Telegram.
	</p>
	<div class="channels">
		<div class="ch" class:on={channels.includes('app')}>
			<div class="ch-head">
				<span class="ch-ic app"><Icon name="bell" size={18} /></span>
				<div class="ch-txt">
					<span class="ch-name">Notificaciones de la app</span>
					<span class="small muted">
						{#if !data.push.devices.length}En ningún dispositivo todavía
						{:else}{data.push.devices.length === 1 ? '1 dispositivo' : `${data.push.devices.length} dispositivos`}{/if}
					</span>
				</div>
				{#if data.available.includes('app')}
					<label class="switch"><input type="checkbox" checked={channels.includes('app')} onchange={() => toggleChannel('app')} /><span></span><span class="sr-only">Avisar por la app</span></label>
				{/if}
			</div>
			<div class="ch-extra push">
				{#if !data.push.publicKey}
					<p class="small muted">Falta <code>ENCRYPTION_KEY</code> en el <code>.env</code> (genera una con <code>openssl rand -hex 32</code>).</p>
				{:else if push === 'loading'}
					<p class="small muted">Comprobando este dispositivo…</p>
				{:else if push === 'ios-browser'}
					<p class="small muted">
						En el iPhone solo funcionan desde la app: en Safari, <b>Compartir › Añadir a pantalla de inicio</b>, ábrela desde ese icono y vuelve aquí.
					</p>
				{:else if push === 'unsupported'}
					<p class="small muted">Este navegador no admite notificaciones.</p>
				{:else if push === 'denied'}
					<p class="small muted">
						Las notificaciones están bloqueadas para el dashboard en este dispositivo. En el iPhone: <i>Ajustes › Notificaciones › dash.</i>; en el ordenador, en los permisos del
						sitio. Luego recarga.
					</p>
				{:else}
					<div class="push-row">
						<span class="small">{push === 'on' ? 'Activadas en este dispositivo' : 'Este dispositivo no las recibe'}</span>
						{#if push === 'on'}
							<button class="btn btn-ghost btn-sm" onclick={disablePush} disabled={pushBusy}>Quitar</button>
						{:else}
							<button class="btn btn-dark btn-sm" onclick={() => enablePush()} disabled={pushBusy}><Icon name="bell" size={14} />{pushBusy ? 'Activando…' : 'Activar aquí'}</button>
						{/if}
					</div>
				{/if}
				{#if data.push.devices.length}
					<ul class="plain devs">
						{#each data.push.devices as d (d.id)}
							<li>
								<Icon name={d.label.startsWith('iPhone') || d.label.startsWith('Android') ? 'smartphone' : 'monitor'} size={15} />
								<span class="small">{d.label}{#if d.endpoint === myEndpoint}<span class="muted"> · este</span>{/if}</span>
								<span class="tiny muted">{d.last_ok ? `última ${ago(d.last_ok)}` : `desde ${ago(d.created_at)}`}</span>
								<button class="btn btn-icon btn-ghost btn-sm" onclick={() => removeDevice(d.id)} aria-label="Quitar {d.label}"><Icon name="close" size={14} /></button>
							</li>
						{/each}
					</ul>
					<button class="btn btn-soft btn-sm" onclick={testPush} disabled={pushTesting}><Icon name="bell" size={14} />{pushTesting ? 'Esperando a que llegue…' : 'Probar en mis dispositivos'}</button>
				{/if}
				{#if results.length}
					<ul class="results small" aria-live="polite">
						{#each results as r (r.id)}
							<li class:bad={r.state !== 'received'}>
								<b translate="no">{r.label}</b>
								{#if r.state === 'received'}<span>La ha recibido. Si no la ves, mira el modo de concentración y el centro de notificaciones.</span>
								{:else if r.state === 'rejected'}<span>{r.reason}</span>
								{:else}<span>Enviada, pero el dispositivo no ha confirmado que le llegue.</span>{/if}
							</li>
						{/each}
					</ul>
					{#if mine && push !== 'ios-browser' && push !== 'unsupported' && push !== 'denied'}
						<button class="btn btn-dark btn-sm" onclick={() => enablePush(true)} disabled={pushBusy}>{pushBusy ? 'Activando…' : 'Volver a activar este dispositivo'}</button>
					{/if}
				{/if}
			</div>
		</div>

		<div class="ch" class:on={channels.includes('telegram')}>
			<div class="ch-head">
				<span class="ch-ic tg"><Icon name="send" size={18} /></span>
				<div class="ch-txt">
					<span class="ch-name">Telegram</span>
					<span class="small muted">
						{#if !data.telegram.token}Sin configurar
						{:else if !data.telegram.chat}Falta tu chat id
						{:else}Bot conectado{/if}
					</span>
				</div>
				{#if data.available.includes('telegram')}
					<label class="switch"><input type="checkbox" checked={channels.includes('telegram')} onchange={() => toggleChannel('telegram')} /><span></span><span class="sr-only">Avisar por Telegram</span></label>
				{/if}
			</div>
			{#if !data.telegram.token || !data.telegram.chat}
				<ol class="steps small">
					{#if !data.telegram.token}
						<li>En Telegram, habla con <b>@BotFather</b>, manda <code>/newbot</code> y elige un nombre.</li>
						<li>Copia el token que te da a <code>TELEGRAM_BOT_TOKEN</code> en el <code>.env</code> y haz <code>docker compose up -d</code>.</li>
					{/if}
					<li>Escríbele <code>/start</code> a tu bot: te contestará con tu chat id.</li>
					<li>Ponlo en <code>TELEGRAM_CHAT_ID</code> y vuelve a hacer <code>docker compose up -d</code>.</li>
				</ol>
			{:else}
				<p class="small muted ch-extra">También puedes escribirle: «recuérdame mañana a las 10 llamar al taller», <code>/p</code> para una idea de proyecto o <code>/hoy</code> para el resumen.</p>
			{/if}
		</div>

		<div class="ch" class:on={channels.includes('ha')}>
			<div class="ch-head">
				<span class="ch-ic ha"><Icon name="home" size={18} /></span>
				<div class="ch-txt">
					<span class="ch-name">App de Home Assistant</span>
					<span class="small muted">
						{#if !data.ha.configured}Sin configurar
						{:else if !data.ha.service}Falta HA_NOTIFY_SERVICE
						{:else}<code>{data.ha.service}</code>{/if}
					</span>
				</div>
				{#if data.available.includes('ha')}
					<label class="switch"><input type="checkbox" checked={channels.includes('ha')} onchange={() => toggleChannel('ha')} /><span></span><span class="sr-only">Avisar por Home Assistant</span></label>
				{/if}
			</div>
			{#if data.ha.service}
				<p class="small muted ch-extra">La notificación trae botones (Hecho, En 1 hora, Mañana) y al tocarla abre el dashboard.</p>
			{:else if data.ha.configured}
				<p class="small muted ch-extra">En HA ve a <i>Herramientas para desarrolladores › Acciones</i>, busca <code>notify.mobile_app_</code> y copia el de tu móvil a <code>HA_NOTIFY_SERVICE</code>.</p>
			{/if}
		</div>

{#if data.features.altavoz}
		<div class="ch" class:on={channels.includes('speaker')}>
			<div class="ch-head">
				<span class="ch-ic spk"><Icon name="volume" size={18} /></span>
				<div class="ch-txt">
					<span class="ch-name">Altavoz de casa</span>
					<span class="small muted">
						{#if !data.ha.configured}Necesita Home Assistant
						{:else if !data.speaker.alexa}Falta Alexa Media Player
						{:else if !data.speaker.entities.length}Elige el Echo abajo
						{:else}{data.speaker.entities.length === 1 ? '1 Echo' : `${data.speaker.entities.length} Echo`}{/if}
					</span>
				</div>
				{#if data.available.includes('speaker')}
					<label class="switch"><input type="checkbox" checked={channels.includes('speaker')} onchange={() => toggleChannel('speaker')} /><span></span><span class="sr-only">Avisar por el altavoz</span></label>
				{/if}
			</div>
			<p class="small muted ch-extra">Te lo dice en voz alta por el Echo (sin botones). En horas de silencio no suena; los demás canales avisan igual.</p>
		</div>
		{/if}
	</div>
	<div class="row-end">
		<button class="btn btn-soft" onclick={test} disabled={testing || channels.length === 0}>
			<Icon name="bell" size={16} />{testing ? 'Enviando…' : 'Enviar prueba'}
		</button>
	</div>
</section>

{#if data.ha.configured && data.features.altavoz}
	<section class="card" aria-label="Altavoz de casa">
		<h2 class="card-title">Altavoz de casa</h2>
		<p class="small muted lead">
			El asistente puede hablar por tus Echo: los avisos de arriba si activas el altavoz, y lo que le pidas («dile a mi hermana que baje a cenar», «avísame en casa cuando…»). Habla
			con la voz de Alexa; escucharte sigue siendo cosa de Alexa.
		</p>
		{#if !data.speaker.alexa}
			<ol class="steps small">
				<li>En Home Assistant, instala <b>Alexa Media Player</b> desde HACS (Integraciones › busca «Alexa Media Player») y reinicia.</li>
				<li>Ajustes › Dispositivos y servicios › Añadir integración › <b>Alexa Media Player</b>: tu cuenta de Amazon, dominio <code>amazon.es</code>, y la clave de la app de autenticación (2FA) para que no caduque.</li>
				<li>En la app de Alexa, en cada Echo: <i>Comunicaciones</i> activado (si no, los anuncios no suenan) y sin «No molestar».</li>
				<li>Recarga esta página: aparecerán tus Echo para elegirlos.</li>
			</ol>
		{:else if !data.speaker.devices.length}
			<p class="small muted">Alexa Media Player está instalada, pero Home Assistant no ve ningún Echo. Revisa la integración.</p>
		{:else}
			<div class="field">
				<span class="label">Por cuáles habla</span>
				<div class="lists">
					{#each data.speaker.devices as d (d.id)}
						<button class="pill" aria-pressed={spk.entities.includes(d.id)} onclick={() => toggleSpeaker(d.id)}>
							{#if spk.entities.includes(d.id)}<Icon name="check" size={13} />{/if}{d.name}
						</button>
					{/each}
				</div>
			</div>
			<div class="spk-row">
				<div class="field">
					<label for="spk-mode">Cómo</label>
					<select id="spk-mode" class="input" bind:value={spk.mode} onchange={() => (spkDirty = true)}>
						<option value="announce">Anuncio (con su «ding»)</option>
						<option value="tts">Solo la voz</option>
					</select>
				</div>
				<div class="field">
					<label for="spk-q1">Silencio desde</label>
					<TimeField id="spk-q1" class="input mono" bind:value={spk.quietFrom} oninput={() => (spkDirty = true)} />
				</div>
				<div class="field">
					<label for="spk-q2">hasta</label>
					<TimeField id="spk-q2" class="input mono" bind:value={spk.quietTo} oninput={() => (spkDirty = true)} />
				</div>
			</div>
			<div class="row-end gap">
				<button class="btn btn-soft" onclick={testSpeaker} disabled={spkTesting || !spk.entities.length}><Icon name="volume" size={16} />{spkTesting ? 'Mandando…' : 'Probar'}</button>
				<button class="btn btn-dark" disabled={!spkDirty} onclick={saveSpeaker}>Guardar</button>
			</div>
		{/if}
	</section>
{/if}

{#if data.ha.configured}
	<section class="card" aria-label="En la pantalla bloqueada">
		<h2 class="card-title">En la pantalla bloqueada</h2>
		<p class="small muted lead">
			Lo que estás haciendo ahora, con su cuenta atrás, sin desbloquear el iPhone. Sale una sola cosa a la vez y se quita al acabar. La enseña la app de Home Assistant, aunque la
			tengas apagada arriba como canal.
		</p>
		{#if data.live.state === 'off'}
			<p class="small muted ch-extra">Falta <code>HA_NOTIFY_SERVICE</code>: búscalo como se explica arriba, en App de Home Assistant.</p>
		{:else}
			{#if data.live.state === 'old'}
				<p class="small warn"><Icon name="warning" size={16} /><span>Tienes Home Assistant {data.live.version} y hace falta el 2026.7 o posterior. Hasta que lo actualices, aquí no saldrá nada.</span></p>
			{:else if data.live.state === 'down'}
				<p class="small warn"><Icon name="warning" size={16} /><span>Home Assistant no contesta ahora mismo.</span></p>
			{/if}
			{#if data.features.foco}
				<label class="inline"><input type="checkbox" class="check" checked={data.live.foco} onchange={(e) => saveLive({ foco: e.currentTarget.checked })} /> Foco, mientras dure</label>
			{/if}
			{#if data.features.habitos}
				<label class="inline"><input type="checkbox" class="check" checked={data.live.entreno} onchange={(e) => saveLive({ entreno: e.currentTarget.checked })} /> Entreno, a la hora de la sesión que tengas reservada</label>
			{/if}
			<p class="small muted ch-extra">
				La primera vez, abre la app de Home Assistant y acepta el permiso. Hace falta iOS 17.2 y tener las <i>Actividades en directo</i> encendidas en los ajustes de iOS de esa
				app. Si fuera de casa no sale, es que la app no llega a tu Home Assistant desde allí.
			</p>
			<div class="row-end">
				<button class="btn btn-soft" onclick={testLive} disabled={liveBusy || data.live.state !== 'ok'}><Icon name="smartphone" size={16} />{liveBusy ? 'Mandando…' : 'Probar en el iPhone'}</button>
			</div>
		{/if}
	</section>
{/if}

<section class="card" aria-label="Horas de silencio">
	<h2 class="card-title">Horas de silencio</h2>
	<p class="small muted lead">
		Lo que puede esperar te llega cuando acaben. Suena igual lo importante (seguridad, servidores caídos, correo urgente), «sal ya» y lo que hayas puesto tú a esa hora.
	</p>
	<div class="quiet">
		<label class="inline"><input type="checkbox" class="check" bind:checked={quiet.enabled} onchange={saveQuiet} /> No molestar</label>
		<div class="field">
			<label for="q1">Desde</label>
			<TimeField id="q1" class="input mono" bind:value={quiet.from} onchange={saveQuiet} disabled={!quiet.enabled} />
		</div>
		<div class="field">
			<label for="q2">Hasta</label>
			<TimeField id="q2" class="input mono" bind:value={quiet.to} onchange={saveQuiet} disabled={!quiet.enabled} />
		</div>
	</div>
</section>

{#if data.features.recordatorios}
<section class="card">
	<h2 class="card-title">Recordatorios</h2>
	<p class="small muted lead">
		Ponle fecha y hora a un recordatorio (tócalo en la tarjeta de Recordatorios) y te avisa a esa hora. Si solo tiene día, a la hora de abajo.
	</p>
	<label class="inline"><input type="checkbox" class="check" bind:checked={enabled} onchange={() => (dirty = true)} /> Avisarme de los recordatorios</label>

	<div class="field hour">
		<label for="rh">Hora para los que solo tienen día</label>
		<TimeField id="rh" class="input mono" bind:value={hour} oninput={() => (dirty = true)} disabled={!enabled} />
	</div>

	{#if data.lists.length}
		<div class="field">
			<span class="label">Avisan</span>
			<div class="lists">
				{#each data.lists as l (l.id)}
					<button class="pill" aria-pressed={isWatched(l.id)} onclick={() => toggleList(l.id)} disabled={!enabled}>
						{#if isWatched(l.id)}<Icon name="check" size={13} />{/if}{l.name}{#if l.withDue}<span class="n">{l.withDue}</span>{/if}
					</button>
				{/each}
			</div>
		</div>
	{/if}
	<div class="row-end">
		<button class="btn btn-dark" disabled={!dirty} onclick={save}>Guardar</button>
	</div>
</section>

<ReminderLists lists={data.lists} byDefault={data.defaultList} pending={data.importing} />
{/if}

<style>
	.quiet {
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 12px 20px;
	}
	.quiet .field {
		width: 110px;
	}
	.quiet .inline {
		flex-basis: 100%;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.card-title {
		margin: 0;
	}
	.lead {
		margin: -6px 0 0;
		line-height: 1.5;
	}
	.channels {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
		gap: 12px;
	}
	.ch {
		border: 1px solid var(--line);
		border-radius: 20px;
		padding: 16px;
		display: flex;
		flex-direction: column;
		gap: 12px;
		transition: border-color 0.15s;
	}
	.ch.on {
		border-color: var(--ink);
	}
	.ch-head {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.ch-ic {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		flex-shrink: 0;
	}
	.ch-ic.tg {
		background: #e3f1fb;
		color: #1f87c8;
	}
	.ch-ic.ha {
		background: #e2f3fb;
		color: #1c9bd1;
	}
	.ch-ic.app {
		background: var(--pop, #d4f23c);
		color: #15161a;
	}
	.push {
		display: grid;
		gap: 10px;
	}
	.push p {
		margin: 0;
	}
	.push-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		flex-wrap: wrap;
	}
	.devs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
	}
	.devs li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 36px;
		color: var(--muted);
	}
	.devs li .small {
		flex: 1;
		min-width: 0;
		color: var(--ink);
	}
	.results {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 8px;
		line-height: 1.45;
	}
	.results li.bad span {
		color: var(--danger, #c0392b);
	}
	.push > .btn {
		justify-self: start;
	}
	.ch-ic.spk {
		background: #efe9fb;
		color: #6b46c1;
	}
	.spk-row {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr);
		gap: 12px;
	}
	.gap {
		gap: 8px;
	}
	.ch-txt {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.ch-name {
		font-weight: 600;
		font-size: 15px;
	}
	.ch-extra {
		margin: 0;
		line-height: 1.5;
	}
	.steps {
		margin: 0;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 6px;
		line-height: 1.45;
		color: var(--muted);
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
	.switch {
		position: relative;
		width: 44px;
		height: 26px;
		flex-shrink: 0;
		cursor: pointer;
	}
	.switch input {
		position: absolute;
		opacity: 0;
		inset: 0;
		margin: 0;
		cursor: pointer;
	}
	.switch span:not(.sr-only) {
		position: absolute;
		inset: 0;
		border-radius: 99px;
		background: var(--line);
		transition: background 0.15s;
		pointer-events: none;
	}
	.switch span:not(.sr-only)::after {
		content: '';
		position: absolute;
		top: 3px;
		left: 3px;
		width: 20px;
		height: 20px;
		border-radius: 99px;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.2);
		transition: transform 0.15s;
	}
	.switch input:checked + span {
		background: var(--ink);
	}
	.switch input:checked + span::after {
		transform: translateX(18px);
	}
	.switch input:focus-visible + span {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px;
	}
	.warn {
		display: flex;
		gap: 10px;
		align-items: center;
		margin: 0;
		background: var(--chip);
		border-radius: 14px;
		padding: 12px 14px;
		line-height: 1.45;
	}
	.warn :global(svg) {
		flex: none;
	}
	.hour {
		max-width: 260px;
	}
	.lists {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.lists .pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.lists .pill[aria-pressed='true'] {
		background: var(--ink);
		color: var(--bg);
	}
	.n {
		font-size: 11px;
		opacity: 0.7;
	}
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	@media (max-width: 700px) {
		.channels,
		.spk-row {
			grid-template-columns: 1fr;
		}
	}
</style>
