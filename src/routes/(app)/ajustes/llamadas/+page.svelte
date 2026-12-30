<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { DAY_LETTER, DAY_NAMES } from '#lib/time.ts';

	let { data } = $props();

	let enabled = $state(false);
	let time = $state('07:30');
	let days = $state<number[]>([]);
	let dirty = $state(false);
	let testing = $state(false);

	$effect(() => {
		enabled = data.morning.enabled;
		time = data.morning.time;
		days = [...data.morning.days];
		dirty = false;
	});

	const ready = $derived(data.health?.outbound === 'ok');

	// ---- Seguimiento de pendientes: lo que tienes apuntado y no mueves ----
	let fuOn = $state(true);
	let fuPer = $state(2);
	let fuIdle = $state(7);
	$effect(() => {
		fuOn = data.followups.enabled;
		fuPer = data.followups.perCall;
		fuIdle = data.followups.idleDays;
	});
	async function saveFollow() {
		try {
			await api('/api/calls', { method: 'PUT', body: { followups: { enabled: fuOn, perCall: fuPer, idleDays: fuIdle } } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Dónde duermes: despertador por el altavoz de casa o por llamada ----
	let speaker = $state('');
	let briefing = $state(false);
	let briefText = $state('');
	$effect(() => {
		speaker = data.home.speaker || data.home.speakers[0]?.id || '';
	});
	async function saveHome(patch: Record<string, string | boolean>) {
		try {
			await api('/api/calls', { method: 'PUT', body: { wake_home: { speaker, ...patch } } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	async function testBriefing() {
		briefing = true;
		briefText = '';
		try {
			const r = await api<{ text: string }>('/api/calls', { body: { briefing: true } });
			briefText = r.text;
			ui.toast('Sonando por el altavoz');
		} catch (e) {
			ui.error(e);
		} finally {
			briefing = false;
		}
	}
	const fmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' });
	const STATUS: Record<string, string> = { done: 'Hecha', failed: 'No se pudo', cancelled: 'Cancelada', calling: 'Llamando…' };

	function toggleDay(d: number) {
		days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
		dirty = true;
	}

	async function save() {
		try {
			await api('/api/calls', { method: 'PUT', body: { enabled, time, days } });
			ui.toast(enabled ? `A hora fija: te llamaré a las ${time}` : 'Llamada a hora fija desactivada');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Modelo con el que empiezan las llamadas ----
	const MODELS = [
		{ id: 'haiku', name: 'Haiku', hint: 'Contesta antes. Para el día a día.' },
		{ id: 'sonnet', name: 'Sonnet', hint: 'Más listo, tarda algo más en cada respuesta.' }
	] as const;
	let model = $state('');
	$effect(() => {
		model = data.model;
	});
	async function setModel(m: string) {
		if (m === model) return;
		const before = model;
		model = m;
		try {
			await api('/api/calls', { method: 'PUT', body: { model: m } });
			ui.toast(`Las llamadas empezarán con ${MODELS.find((x) => x.id === m)?.name ?? m}`);
		} catch (e) {
			model = before;
			ui.error(e);
		}
	}

	// ---- Grabaciones ----
	const KEEP = [
		{ d: 0, label: 'No grabar' },
		{ d: 7, label: '7 días' },
		{ d: 30, label: '30 días' },
		{ d: 90, label: '90 días' },
		{ d: -1, label: 'Siempre' }
	] as const;
	let keep = $state<number | null>(null);
	$effect(() => {
		keep = data.recordDays;
	});
	const keepNow = $derived(keep ?? 30);
	async function setKeep(d: number) {
		if (d === keep) return;
		const before = keep;
		keep = d;
		try {
			await api('/api/calls', { method: 'PUT', body: { record_days: d } });
			ui.toast(d === 0 ? 'Las llamadas ya no se graban' : d === -1 ? 'Las grabaciones se guardan siempre' : `Las grabaciones se guardan ${d} días`);
		} catch (e) {
			keep = before;
			ui.error(e);
		}
	}

	// ---- Tope de llamadas por hora ----
	const CAPS = [
		{ n: 6, label: '6' },
		{ n: 12, label: '12' },
		{ n: 20, label: '20' },
		{ n: 0, label: 'Sin límite' }
	] as const;
	let cap = $state<number | null>(null);
	$effect(() => {
		cap = data.perHour;
	});
	const capNow = $derived(cap ?? 6);
	async function setCap(n: number) {
		if (n === cap) return;
		const before = cap;
		cap = n;
		try {
			await api('/api/calls', { method: 'PUT', body: { per_hour: n } });
			ui.toast(n === 0 ? 'Sin límite de llamadas por hora' : `Como mucho ${n} llamadas por hora`);
		} catch (e) {
			cap = before;
			ui.error(e);
		}
	}

	async function test() {
		testing = true;
		try {
			await api('/api/calls', { body: {} });
			ui.toast('Te estoy llamando');
		} catch (e) {
			ui.error(e);
		} finally {
			testing = false;
		}
	}

	async function cancel(id: number) {
		try {
			await api('/api/calls', { method: 'DELETE', body: { id } });
			ui.toast('Llamada cancelada');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
</script>

<svelte:head><title>Llamadas · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Llamadas</h1>
		<p>Claude te llama por teléfono: cuando se lo pides («llámame mañana a las 7:30», «llámame a las 18 para recordarme lo del taller») y, si quieres, cada mañana para contarte el día. Si no lo coges, te llega el motivo como aviso.</p>
	</div>
</div>

<section class="card status" class:ok={ready}>
	<span class="st-ic"><Icon name={ready ? 'phone' : 'warning'} size={18} /></span>
	<div class="st-txt">
		{#if !data.enabled}
			<span class="st-title">Falta el servidor de voz</span>
			<span class="small muted">Pon <code>VOICE_URL</code> y <code>VOICE_SECRET</code> en el <code>.env</code> del dashboard.</span>
		{:else if !data.health?.reachable}
			<span class="st-title">El servidor de voz no responde</span>
			<span class="small muted">Comprueba que está arrancado y que <code>VOICE_URL</code> apunta a él.</span>
		{:else if !ready}
			<span class="st-title">Falta configurar el teléfono</span>
			<span class="small muted">En el <code>.env</code> de voz: {data.health.outbound?.replace(/^falta /, '')}. Mientras tanto, las llamadas que pidas te llegarán como aviso.</span>
		{:else}
			<span class="st-title">Listo para llamarte</span>
			<span class="small muted">Desde tu número de Twilio a tu móvil.</span>
		{/if}
	</div>
	<button class="btn btn-soft" onclick={test} disabled={testing || !ready}>
		<Icon name="phone" size={16} />{testing ? 'Llamando…' : 'Probar'}
	</button>
</section>

<section class="card">
	<div>
		<h2 class="card-title">Modelo</h2>
		<p class="small muted lead">Con el que empieza cada llamada, la hagas tú o te llame Claude. Durante la llamada lo cambias con las teclas: 1 Haiku, 2 Sonnet, 3 Opus.</p>
	</div>
	<div class="models" role="radiogroup" aria-label="Modelo con el que empiezan las llamadas">
		{#each MODELS as m (m.id)}
			<button role="radio" aria-checked={model === m.id || (!model && m.id === 'haiku')} class="model" onclick={() => setModel(m.id)}>
				<strong>{m.name}</strong>
				<span class="small muted">{m.hint}</span>
			</button>
		{/each}
	</div>
	{#if !model}<p class="tiny muted">Ahora manda el CLAUDE_MODEL del .env del servidor de voz (Haiku si no pone nada). Al elegir aquí, manda esto.</p>{/if}
</section>

<section class="card">
	<div>
		<h2 class="card-title">Llamadas por hora</h2>
		<p class="small muted lead">
			Tope de llamadas que puede hacer Claude en una hora (las que te hace a ti, los recados y las que hace en tu nombre), por si algo se descontrola y se pone a llamar sin parar. Las que haces tú no cuentan.
		</p>
	</div>
	<div class="keep" role="radiogroup" aria-label="Llamadas salientes como mucho por hora">
		{#each CAPS as c (c.n)}
			<button role="radio" aria-checked={capNow === c.n} class="kopt" onclick={() => setCap(c.n)}>{c.label}</button>
		{/each}
	</div>
	{#if cap === null}<p class="tiny muted">Ahora manda OUTBOUND_PER_HOUR del .env del servidor de voz (6 si no pone nada).</p>{/if}
	{#if cap === 0}<p class="tiny muted">Sin límite, cada llamada sigue costando en Twilio: mira el gasto en <a href="/ajustes/consumo">Consumo</a>.</p>{/if}
</section>

<section class="card">
	<div>
		<h2 class="card-title">Grabaciones</h2>
		<p class="small muted lead">
			Cada llamada se graba entera (tú y Claude, o Claude y la persona a la que llama en tu nombre) y la escuchas en <a href="/ajustes/consumo">Consumo</a>, junto a lo que costó. Se guardan en el servidor de voz y se borran solas pasado este tiempo.
		</p>
	</div>
	<div class="keep" role="radiogroup" aria-label="Cuánto se guardan las grabaciones">
		{#each KEEP as k (k.d)}
			<button role="radio" aria-checked={keepNow === k.d} class="kopt" onclick={() => setKeep(k.d)}>{k.label}</button>
		{/each}
	</div>
	<p class="tiny muted">
		{#if keep === null}Ahora manda RECORDINGS_DAYS del .env del servidor de voz (30 días si no pone nada).{/if}
		Ocupan alrededor de 2 MB por minuto desde la web y 1 MB por minuto por teléfono. Si las llamadas en tu nombre son a otras personas, ten en cuenta que también se graban.
	</p>
</section>

<section class="card">
	<h2 class="card-title">Llamada de buenos días</h2>
	<p class="small muted lead">
		Te despierta, comprueba que estás despierto y te cuenta tu día: lo primero que tienes, a qué hora salir, el tiempo y lo pendiente. Luego le puedes pedir lo
		que quieras. Se pone desde un atajo del iPhone, a la vez que tus alarmas: le dices a qué hora suena la primera, pone otra 3 minutos después y te llamo a los
		5. Si no lo coges, insisto a los 3 minutos (hasta 3 veces).
	</p>
	{#if data.home.ha}
		<div class="home">
			<div class="home-head">
				<Icon name="home" size={16} />
				<span><b>Si duermes en casa</b></span>
				<label class="switch home-sw">
					<input type="checkbox" checked={data.home.enabled} onchange={(e) => saveHome({ enabled: e.currentTarget.checked })} />
					<span></span><span class="sr-only">Despertar por el altavoz cuando duermes en casa</span>
				</label>
			</div>
			{#if !data.home.enabled}
				<p class="small muted">Desactivado: aunque lances el atajo con la etiqueta NFC, te llamo al móvil.</p>
			{/if}
			<p class="small muted">
				Lanza el atajo con la etiqueta NFC de tu cuarto: entonces, a la hora de la llamada no te llamo, te cuenta el día el Echo de tu habitación (el tiempo, lo que tienes y
				lo que tienes que hacer, si toca gimnasio, los correos importantes y las noticias) con la voz de Alexa. Si lanzas el atajo a mano, o el altavoz falla, te llamo
				como siempre.
			</p>
			{#if !data.home.enabled}
				<!-- nada más que configurar -->
			{:else if !data.home.alexa}
				<p class="small muted">Antes instala Alexa Media Player en Home Assistant (lo explica <a href="/ajustes/avisos">Ajustes › Avisos</a>).</p>
			{:else if !data.home.speakers.length}
				<p class="small muted">Home Assistant no ve ningún Echo: revisa Alexa Media Player.</p>
			{:else}
				<div class="home-grid">
					<div class="field">
						<label for="wh-spk">Echo de tu habitación</label>
						<select id="wh-spk" class="input" bind:value={speaker} onchange={() => saveHome({ speaker })}>
							{#each data.home.speakers as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
						</select>
					</div>
				</div>
				<div class="row-end">
					<button class="btn btn-soft btn-sm" onclick={testBriefing} disabled={briefing || !speaker}>
						<Icon name="volume" size={14} />{briefing ? 'Preparándolo (unos segundos)…' : 'Probar ahora'}
					</button>
				</div>
				{#if briefText}<p class="small brief">«{briefText}»</p>{/if}
			{/if}
		</div>
	{/if}
	{#if data.wake}
		<div class="wake">
			<Icon name="sun" size={16} />
			<span>Próxima: <b>{fmt.format(data.wake.at)}</b>{data.wake.via === 'altavoz' ? ' · por el altavoz' : ' · llamada'}</span>
			<button class="btn btn-soft btn-sm" onclick={() => cancel(data.wake!.id)}>Quitar</button>
		</div>
	{:else}
		<p class="small muted nowake">No hay ninguna puesta. Lanza el atajo antes de dormir.</p>
	{/if}
	<details class="guide">
		<summary>Cómo hacer el atajo</summary>
		<ol>
			<li>En <a href="/ajustes/apps">Apps y tokens</a>, crea un token con el permiso <b>Llamada de buenos días</b> y cópialo.</li>
			<li>
				App Atajos › nuevo atajo, llámalo «Despertar». En sus detalles (ⓘ) activa <i>Recibir entrada</i> de tipo <i>Texto</i>.
			</li>
			<li>
				<b>Obtener contenido de URL</b>: <code>{data.origin}/api/v1/wake/suggestion</code>, método <i>GET</i>, cabecera <code>Authorization</code> =
				<code>Bearer</code> + espacio + tu token. Te dice qué tienes mañana y a qué hora levantarte.
			</li>
			<li>
				<b>Obtener valor de diccionario</b> <code>at</code> y, detrás, <b>Obtener fechas de la entrada</b>. Luego otro <b>Obtener valor de diccionario</b>,
				<code>text</code>, también del <i>Contenido de URL</i>.
			</li>
			<li>
				<b>Pedir entrada</b>, tipo <i>Hora</i>: como pregunta, el valor de <code>text</code>; como respuesta por omisión, las <i>Fechas</i>. Sale la hora recomendada ya
				puesta y la cambias si quieres.
			</li>
			<li><b>Crear alarma</b> a la <i>Entrada proporcionada</i>, con la etiqueta «Despertar».</li>
			<li><b>Ajustar fecha</b>: <i>Sumar</i> 3 minutos a la <i>Entrada proporcionada</i>, y <b>Crear alarma</b> a esa <i>Fecha ajustada</i> («Despertar · 2»).</li>
			<li>
				Otro <b>Ajustar fecha</b>: <i>Sumar</i> 5 minutos a la <i>Entrada proporcionada</i> (otra vez la entrada, no el resultado anterior). Detrás,
				<b>Formatear fecha</b> esa <i>Fecha ajustada</i> con formato <i>Personalizado</i> <code>HH:mm</code>: es la hora de la llamada.
			</li>
			<li>
				<b>Obtener contenido de URL</b>: <code>{data.origin}/api/v1/wake</code>, método <i>POST</i>, cabecera <code>Authorization</code> =
				<code>Bearer</code> + espacio + tu token, cuerpo <i>JSON</i> con <code>time</code> (Texto: la fecha formateada) y <code>donde</code> (Texto: la variable
				<i>Entrada del atajo</i>).
			</li>
			<li>
				<b>Obtener valor de diccionario</b> <code>message</code> y <b>Mostrar notificación</b> con ese valor: te dice cuánto falta para la alarma y a qué hora te
				llamo, p. ej. «La alarma suena dentro de 7 h 25 min (a las 07:30). Te llamo mañana a las 07:35».
			</li>
			<li>
				<b>Para la etiqueta NFC de tu cuarto:</b> Atajos › <i>Automatización</i> › <b>+</b> › <i>NFC</i> › <i>Escanear</i> y acerca la etiqueta (ponle nombre, «Cuarto»). Elige
				<i>Ejecutar inmediatamente</i> y como acción <b>Ejecutar atajo</b> «Despertar» con <i>Entrada</i> el texto <code>casa</code>. Así, con la etiqueta, el atajo manda
				<code>donde: casa</code> y te despierta el Echo; lanzado a mano va vacío y te llamo.
			</li>
		</ol>
		<p>
			Solo con la hora, la llamada es la próxima vez que sean esas horas (si son las 23:00 y pones la alarma a las 7:30, te llamo mañana a las 7:35). Si lo lanzas otra vez, cambia la hora. Para
			que no te llame, el mismo <i>Obtener contenido de URL</i> con método <i>DELETE</i>.
		</p>
	</details>

	<details class="fixed" open={enabled}>
		<summary>A hora fija, sin el atajo</summary>
		<div class="row fixed-row">
			<p class="small muted">Para los días que no lances el atajo. Si un día lo pones con el atajo, manda el atajo.</p>
			<label class="switch"><input type="checkbox" bind:checked={enabled} onchange={() => (dirty = true)} /><span></span><span class="sr-only">Activar la llamada a hora fija</span></label>
		</div>
		<div class="opts" class:off={!enabled}>
			<div class="field when">
				<label for="mt">Hora</label>
				<TimeField id="mt" class="input mono" bind:value={time} oninput={() => (dirty = true)} disabled={!enabled} />
			</div>
			<div class="field">
				<span class="label">Días</span>
				<div class="days" role="group" aria-label="Días">
					{#each DAY_LETTER as l, i}
						<button class="day" aria-pressed={days.includes(i)} aria-label={DAY_NAMES[i]} title={DAY_NAMES[i]} onclick={() => toggleDay(i)} disabled={!enabled}>{l}</button>
					{/each}
				</div>
			</div>
		</div>
		<div class="row-end">
			<button class="btn btn-dark" disabled={!dirty || (enabled && !days.length)} onclick={save}>Guardar</button>
		</div>
	</details>
</section>

<section class="card">
	<h2 class="card-title">Pendientes que se te pasan</h2>
	<p class="small muted fu-p">
		En las llamadas programadas (la de buenos días, el despertador y las que le pidas), Claude te recuerda lo que tienes apuntado en Proyectos y llevas días sin tocar. Tú le contestas («a
		finales de noviembre», «ya está», «gracias, se me había olvidado») y lo apunta: no vuelve a insistir hasta entonces, y lo recuerda hasta que lo termines.
	</p>
	<label class="fu-row"><input type="checkbox" bind:checked={fuOn} onchange={saveFollow} /> <span>Recordarme los pendientes en las llamadas</span></label>
	{#if fuOn}
		<div class="fu-opts">
			<label>
				<span class="small muted">Cuántos por llamada</span>
				<select class="input" bind:value={fuPer} onchange={saveFollow}>
					{#each [1, 2, 3, 4, 5] as n}<option value={n}>{n}</option>{/each}
				</select>
			</label>
			<label>
				<span class="small muted">Cuando lleven parados</span>
				<select class="input" bind:value={fuIdle} onchange={saveFollow}>
					{#each [3, 5, 7, 10, 14, 21, 30] as n}<option value={n}>{n} días</option>{/each}
				</select>
			</label>
		</div>
		{#if data.followups.next.length}
			<p class="small muted fu-p">Lo próximo que te recordará:</p>
			<ul class="fu-list">
				{#each data.followups.next as f (f.project_id)}
					<li>
						<a href="/proyectos/{f.project_id}" translate="no">{f.title}</a>
						<span class="tiny muted">{f.idle} días parado{#if f.said}{' · dijiste: '}<span translate="no">«{f.said}»</span>{/if}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="small muted fu-p">Ahora mismo no hay nada parado que recordarte.</p>
		{/if}
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Programadas</h2>
	{#if data.upcoming.length}
		<ul class="calls">
			{#each data.upcoming as c (c.id)}
				<li>
					<span class="c-ic"><Icon name={c.kind === 'morning' || c.kind === 'wake' ? 'sun' : 'clock'} size={16} /></span>
					<div class="c-txt">
						<span class="c-when">{fmt.format(c.at)}</span>
						<span class="small muted">{c.reason}</span>
					</div>
					<button class="icon-btn" onclick={() => cancel(c.id)} aria-label="Cancelar la llamada"><Icon name="close" size={16} /></button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="small muted empty">Nada programado. Pídeselo a Claude en el chat, en Telegram o en una llamada: «llámame el viernes a las 9 para recordarme la ITV».</p>
	{/if}

	{#if data.recent.length}
		<h3 class="sub">Últimas</h3>
		<ul class="calls past">
			{#each data.recent as c (c.id)}
				<li>
					<span class="c-ic"><Icon name={c.status === 'done' ? 'check' : c.status === 'failed' ? 'warning' : 'close'} size={15} /></span>
					<div class="c-txt">
						<span class="c-when">{fmt.format(c.at)} · {STATUS[c.status] ?? c.status}</span>
						<span class="small muted">{c.status === 'failed' && c.result ? c.result : c.reason}</span>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">En tu nombre</h2>
	<p class="small muted lead">
		Claude puede llamar a un sitio o a alguien por ti y hablar con quien lo coja: «llama al restaurante y reserva para dos el viernes a las nueve y apúntalo», «llama a Sofía y pregúntale a qué hora quedamos, y luego llámame».
		Se presenta como tu asistente virtual, solo cuenta lo que le digas y te pide confirmación antes de llamar.
	</p>
	{#if data.agentCalls.length}
		<ul class="calls past ag">
			{#each data.agentCalls as c (c.id)}
				<li>
					<span class="c-ic"><Icon name={c.status === 'done' ? 'check' : c.status === 'failed' ? 'warning' : 'phone'} size={15} /></span>
					<div class="c-txt">
						<span class="c-when">{fmt.format(c.created_at)} · {c.name ?? c.to_number}</span>
						<span class="small">{c.goal}</span>
						<span class="small muted">
							{#if c.status === 'calling'}Llamando…{:else if c.status === 'processing'}Leyendo la conversación…{:else}{c.result ?? c.why ?? ''}{/if}
						</span>
						{#if c.transcript}
							<details>
								<summary class="small muted">Ver la conversación</summary>
								<pre class="small">{c.transcript}</pre>
							</details>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.ag .c-txt {
		gap: 3px;
	}
	.home {
		border: 1px solid var(--line);
		border-radius: 16px;
		padding: 14px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.home p {
		margin: 0;
		line-height: 1.5;
	}
	.home-head {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.home-sw {
		margin-left: auto;
	}
	.home-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
		gap: 10px;
	}
	.brief {
		background: var(--card-2);
		border-radius: 12px;
		padding: 10px 12px;
		line-height: 1.5;
	}
	.wake {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 12px 0 4px;
		padding: 10px 14px;
		border-radius: 14px;
		background: var(--chip);
		font-size: 14px;
	}
	.wake span {
		flex: 1;
		min-width: 0;
	}
	.wake button {
		flex: none;
	}
	.nowake {
		margin: 12px 0 0;
	}
	.fixed {
		margin-top: 14px;
		border-top: 1px solid var(--line-soft);
		padding-top: 10px;
	}
	.fixed summary {
		cursor: pointer;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
		padding: 4px 0;
	}
	.fixed-row {
		margin: 6px 0 10px;
	}
	.fixed-row p {
		margin: 0;
	}
	.guide {
		margin-top: 10px;
		font-size: 13px;
		line-height: 1.55;
	}
	.guide summary {
		cursor: pointer;
		color: var(--link);
		font-weight: 600;
		padding: 4px 0;
	}
	.guide ol {
		margin: 6px 0 0;
		padding-left: 18px;
		display: grid;
		gap: 8px;
	}
	.guide p {
		margin: 10px 0 0;
		color: var(--muted);
	}
	.guide a {
		color: var(--link);
	}
	.ag details summary {
		cursor: pointer;
	}
	.ag pre {
		white-space: pre-wrap;
		font-family: inherit;
		margin: 6px 0 0;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--chip);
		max-height: 260px;
		overflow: auto;
		line-height: 1.5;
	}
	section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.models {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.model {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		text-align: left;
		padding: 14px 16px;
		border-radius: var(--radius-md);
		border: 1.5px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		cursor: pointer;
	}
	.model[aria-checked='true'] {
		border-color: var(--ink);
		box-shadow: inset 0 0 0 1px var(--ink);
	}
	.model strong {
		font-size: 15px;
	}
	.lead a,
	.tiny a {
		color: var(--ink);
	}
	.keep {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.kopt {
		border: 1.5px solid var(--line);
		background: var(--card);
		color: var(--ink);
		border-radius: 99px;
		padding: 8px 14px;
		font: inherit;
		font-size: 13.5px;
		cursor: pointer;
	}
	.kopt[aria-checked='true'] {
		background: var(--ink);
		color: var(--bg);
		border-color: var(--ink);
	}
	@media (max-width: 520px) {
		.models {
			grid-template-columns: 1fr;
		}
	}
	.fu-p {
		margin: 0 0 10px;
	}
	.fu-row {
		display: flex;
		gap: 10px;
		align-items: center;
		font-size: 14px;
		margin-bottom: 10px;
	}
	.fu-opts {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
		margin-bottom: 12px;
	}
	.fu-opts label {
		display: grid;
		gap: 4px;
	}
	.fu-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 6px;
	}
	.fu-list li {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 10px;
		align-items: baseline;
		font-size: 14px;
	}
	.fu-list a {
		color: var(--ink);
	}
	.card-title {
		margin: 0;
	}
	.lead {
		margin: 6px 0 0;
		line-height: 1.5;
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.92em;
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
	.status {
		flex-direction: row;
		align-items: center;
		gap: 14px;
	}
	.st-ic {
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: 12px;
		flex-shrink: 0;
		background: #fdf0dc;
		color: #b9770e;
	}
	.status.ok .st-ic {
		background: var(--chip);
		color: var(--ok);
	}
	.st-txt {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
		line-height: 1.45;
	}
	.st-title {
		font-weight: 600;
		font-size: 15px;
	}
	.row {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: 16px 28px;
		transition: opacity 0.15s;
	}
	.opts.off {
		opacity: 0.5;
	}
	.when {
		width: 140px;
	}
	.days {
		display: flex;
		gap: 6px;
	}
	.day {
		width: 40px;
		height: 40px;
		border-radius: 99px;
		border: 1px solid var(--line);
		background: transparent;
		color: var(--ink);
		font-weight: 600;
		font-size: 13px;
	}
	.day[aria-pressed='true'] {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--bg);
	}
	.calls {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.calls li {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 12px 12px 12px 14px;
		border: 1px solid var(--line);
		border-radius: 18px;
	}
	.past li {
		border-style: dashed;
		padding-block: 10px;
	}
	.c-ic {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 10px;
		background: var(--chip);
		color: var(--muted);
		flex-shrink: 0;
	}
	.c-txt {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
		min-width: 0;
		line-height: 1.4;
	}
	.c-when {
		font-size: 14px;
		font-weight: 500;
	}
	.c-when::first-letter {
		text-transform: uppercase;
	}
	.icon-btn {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		border-radius: 99px;
		border: 0;
		background: transparent;
		color: var(--muted);
		flex-shrink: 0;
	}
	.icon-btn:hover {
		background: var(--chip);
		color: var(--ink);
	}
	.sub {
		margin: 6px 0 -6px;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
	}
	.empty {
		margin: 0;
		line-height: 1.5;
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
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	@media (max-width: 600px) {
		.status {
			flex-wrap: wrap;
		}
		.status .btn {
			width: 100%;
			justify-content: center;
		}
		.day {
			width: 36px;
			height: 36px;
		}
	}
</style>
