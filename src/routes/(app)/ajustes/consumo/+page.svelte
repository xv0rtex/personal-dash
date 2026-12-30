<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	const u = $derived(data.usage);

	// ---- Formatos ----
	const usd = (v: number) => {
		if (v > 0 && v < 0.001) return '< 0,001 US$';
		const d = v > 0 && v < 0.1 ? 3 : 2;
		return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'USD', minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
	};
	const eur = (v: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(v);
	const compact = (n: number) => new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
	const num = (n: number) => new Intl.NumberFormat('es-ES').format(Math.round(n));
	const mins = (sec: number) => (sec < 60 ? `${Math.round(sec)} s` : `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(sec / 60)} min`);
	const monthName = (m: string) => {
		const [y, mm] = m.split('-').map(Number);
		const s = new Date(y, mm - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
		return s[0].toUpperCase() + s.slice(1);
	};
	const when = (ms: number) =>
		new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
	const dayNum = (iso: string) => Number(iso.slice(8));

	// ---- Mes ----
	const idx = $derived(data.months.indexOf(u.month));
	const go = (m: string) => goto(`/ajustes/consumo?mes=${m}`, { reset: false });

	// ---- Gráfica diaria: una serie cada vez ----
	let series = $state<'paid' | 'subscription'>('paid');
	const hasSub = $derived(u.total.subscription > 0);
	$effect(() => {
		if (!hasSub && series === 'subscription') series = 'paid';
	});
	const max = $derived(Math.max(...u.days.map((d) => d[series]), 0));
	let hover = $state<number | null>(null);
	const hovered = $derived(hover === null ? null : u.days[hover]);

	// ---- Cuentas ----
	const acc = $derived(data.account && !('error' in data.account) ? data.account : null);
	const accError = $derived(data.account && 'error' in data.account ? data.account.error : null);
	const elevenPct = $derived(acc?.eleven?.used != null && acc.eleven.limit ? Math.min(100, Math.round((acc.eleven.used / acc.eleven.limit) * 100)) : null);

	let allRecent = $state(false);

	// ---- Gasto real: la cuota de la suscripción + lo que se paga por uso (en dólares, pasado a euros) ----
	const subEur = $derived(u.prices.subscriptionEur ?? 0);
	const realEur = $derived(subEur + u.total.paid * (u.prices.usdEur ?? 0.86));
	/** Cuántas veces sacas la cuota: lo que costaría con la API frente a lo que pagas */
	const payback = $derived(subEur > 0 && u.total.subscription > 0 ? u.total.subscription / (subEur / (u.prices.usdEur || 0.86)) : null);

	// ---- Por uso: de más a menos, los primeros (tantos como servicios, para que cuadre con la columna de al lado) ----
	const bySourceSorted = $derived([...u.bySource].sort((a, b) => b.paid + b.subscription - (a.paid + a.subscription)));
	const topN = $derived(Math.max(4, u.byService.length));
	let allSources = $state(false);

	// ---- Límites de la suscripción de Claude ----
	const cl = $derived(data.claudeLimits);
	const hm = (ms: number) => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
	let calSession = $state<number | null>(null);
	let calWeek = $state<number | null>(null);
	let calReset = $state('');
	let calWeekDay = $state(0);
	let calWeekTime = $state('');
	let calOpen = $state(false);
	const DAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
	const dayHm = (ms: number) =>
		new Intl.DateTimeFormat('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms).replace(',', ' a las').replace('.', '');
	const canCalibrate = $derived(!!(calSession || calWeek || calReset || (calWeekDay && calWeekTime)));
	async function calibrate() {
		try {
			await api('/api/usage', {
				method: 'PUT',
				body: {
					calibrate: {
						session: calSession || null,
						week: calWeek || null,
						sessionReset: calReset || null,
						weekDay: calWeekDay || null,
						weekTime: calWeekTime || null
					}
				}
			});
			ui.toast(calSession || calWeek ? 'Calibrado: ya puedo estimar el %' : 'Apuntado cuándo se reinicia');
			calOpen = false;
			calSession = calWeek = null;
			calReset = calWeekTime = '';
			calWeekDay = 0;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	const meterLevel = (p: number) => (p >= 90 ? 'crit' : p >= 70 ? 'warn' : '');

	// ---- Grabaciones de las llamadas ----
	let playing = $state<string | null>(null);
	const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;
	const mb = (b: number) => `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(b / 1e6)} MB`;
	let gone = $state<string[]>([]);
	async function removeRecording(ref: string, file: string) {
		try {
			await api(`/api/calls/recording/${file}`, { method: 'DELETE', body: {} });
			gone = [...gone, ref];
			if (playing === ref) playing = null;
			ui.toast('Grabación borrada');
		} catch (e) {
			ui.error(e);
		}
	}
	let confirmDel = $state<string | null>(null);
	let macSent = $state<string[]>([]);
	async function recToMac(file: string) {
		try {
			const r = await api<{ path: string }>('/api/sync/send', { body: { kind: 'recording', id: file } });
			macSent = [...macSent, file];
			ui.toast(`En tu Mac: ${r.path}`);
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Precios ----
	let p = $state({ subscriptionEur: 0, usdEur: 0.86, eleven: 0.05, stt: 0.003, openaiTts: 0.015 });
	let dirty = $state(false);
	$effect(() => {
		p = { ...data.usage.prices };
		dirty = false;
	});
	async function savePrices() {
		try {
			await api('/api/usage', { method: 'PUT', body: p });
			ui.toast('Precios guardados');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const detail = (r: { tokens: number; sttSec: number; ttsChars: number; phoneSec: number }) =>
		[
			r.tokens ? `${compact(r.tokens)} tokens` : '',
			r.sttSec ? `${mins(r.sttSec)} oídos` : '',
			r.ttsChars ? `${num(r.ttsChars)} caracteres de voz` : '',
			r.phoneSec ? `${mins(r.phoneSec)} de teléfono` : ''
		]
			.filter(Boolean)
			.join(' · ');
</script>

<svelte:head><title>Consumo · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Consumo</h1>
		<p>Lo que gastas en Claude, en la transcripción, en la voz y en el teléfono, sumando el chat, Telegram, el resumen y las llamadas.</p>
	</div>
</div>

<div class="months" role="group" aria-label="Mes">
	<button class="btn btn-soft btn-icon" disabled={idx >= data.months.length - 1} onclick={() => go(data.months[idx + 1])} aria-label="Mes anterior">
		<Icon name="back" size={16} />
	</button>
	<span class="month serif">{monthName(u.month)}</span>
	<button class="btn btn-soft btn-icon flip" disabled={idx <= 0} onclick={() => go(data.months[idx - 1])} aria-label="Mes siguiente">
		<Icon name="back" size={16} />
	</button>
</div>

<div class="tiles">
	<section class="card tile">
		<span class="t-l">Gasto real</span>
		{#if subEur > 0}
			<span class="t-v serif">{eur(realEur)}</span>
			<span class="t-s small muted">
				Suscripción de Claude ({eur(subEur)}) + {usd(u.total.paid)} por uso (OpenAI, ElevenLabs y Twilio{data.claudeMode ===
				'API'
					? ', y Claude por API'
					: ''}). Los dólares, pasados a euros aproximados.
			</span>
		{:else}
			<span class="t-v serif">{usd(u.total.paid)}</span>
			<span class="t-s small muted">OpenAI, ElevenLabs y Twilio{data.claudeMode === 'API' ? ', y Claude por API' : ''}. Aproximado: lo exacto, en cada servicio.</span>
		{/if}
	</section>
	<section class="card tile">
		<span class="t-l">Claude con tu suscripción</span>
		<span class="t-v serif">{usd(u.total.subscription)}</span>
		<span class="t-s small muted">
			Lo que costaría con la API{subEur > 0 ? '' : ' (no lo pagas)'}.
			{#if payback !== null}
				{payback >= 1 ? `Le sacas ${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 }).format(payback)} veces lo que pagas.` : `Llevas el ${Math.round(payback * 100)} % de lo que pagas.`}
			{/if}
		</span>
	</section>
	<section class="card tile">
		<span class="t-l">Tokens de Claude</span>
		<span class="t-v serif">{compact(u.claude.input + u.claude.output + u.claude.cacheRead + u.claude.cacheWrite)}</span>
		<span class="t-s small muted">
			{compact(u.claude.output)} escritos · {compact(u.claude.input + u.claude.cacheWrite)} leídos · {compact(u.claude.cacheRead)} de caché
		</span>
	</section>
</div>

{#if cl}
	<section class="card">
		<div class="card-head">
			<h2 class="card-title">Límites de Claude</h2>
			{#if !cl.real}<button class="link small" onclick={() => (calOpen = !calOpen)}>{cl.limits.session || cl.limits.week ? 'Recalibrar' : 'Calibrar'}</button>{/if}
		</div>
		{#if cl.real}
			<p class="small muted lead">
				Lo que llevas gastado de tu plan, según Claude. Cuenta todo lo de tu cuenta, no solo el dashboard. Visto {when(cl.real.at)}.
				{#if cl.real.pressure !== 'bien'}<b>Vas justo: TARS contesta con Haiku y no piensa por su cuenta hasta que se reinicie.</b>{/if}
			</p>
			<div class="limits">
				{#each [{ l: 'Sesión de 5 h', r: cl.real.session, w: cl.session }, { l: 'Esta semana', r: cl.real.week, w: cl.week }] as x (x.l)}
					{@const p = x.r ? Math.round(x.r.used * 100) : 0}
					<div class="lim">
						<span class="a-l">{x.l}</span>
						<span class="a-v mono">{p} %</span>
						<span class="meter {meterLevel(p)}" role="meter" aria-valuenow={Math.min(100, p)} aria-valuemin={0} aria-valuemax={100} aria-label="{x.l}: gastado"><span style="width: {Math.min(100, p)}%"></span></span>
						<span class="tiny muted">{x.r ? `Se reinicia el ${dayHm(x.r.resetsAt)}` : 'Ya se ha reiniciado'} · el dashboard, {x.w.uses} {x.w.uses === 1 ? 'uso' : 'usos'}</span>
					</div>
				{/each}
			</div>
		{:else}
		<p class="small muted lead">Solo lo que gasta este dashboard (resúmenes, chat, llamadas, memoria…), frente a lo que da tu plan. Lo que uses en claude.ai o en otras apps no cuenta aquí.</p>
		<div class="limits">
			{#each [{ k: 'session', l: 'Sesión de 5 h', w: cl.session }, { k: 'week', l: cl.week.start ? 'Esta semana' : 'Últimos 7 días', w: cl.week }] as x (x.k)}
				{@const fx = u.prices.usdEur ?? 0.86}
				<div class="lim">
					<span class="a-l">{x.l}</span>
					{#if x.w.pct !== null}
						<span class="a-v mono">{x.w.pct.toLocaleString('es-ES')} %</span>
						<span class="meter {meterLevel(x.w.pct)}" role="meter" aria-valuenow={Math.min(100, x.w.pct)} aria-valuemin={0} aria-valuemax={100} aria-label="{x.l}: uso estimado del dashboard"
							><span style="width: {Math.min(100, x.w.pct)}%"></span></span
						>
					{:else}
						<span class="a-v mono">{eur(x.w.cost * fx)}</span>
					{/if}
					<span class="small">
						{#if x.w.pct !== null}equivale a <b>{eur(x.w.cost * fx)}</b> a precio de API{:else}a precio de API · calibra para ver el %{/if}
						{#if x.k === 'week' && x.w.pct !== null && subEur > 0}
							· {eur(((subEur * 7) / 30.44) * (x.w.pct / 100))} de lo que pagas a la semana
						{/if}
					</span>
					<span class="tiny muted">
						{x.w.uses} {x.w.uses === 1 ? 'uso' : 'usos'}
						{#if x.k === 'session'}
							· {cl.session.end && cl.session.start
								? cl.session.known
									? `se reinicia a las ${hm(cl.session.end)}`
									: `empezó a las ${hm(cl.session.start)}, se reinicia a las ${hm(cl.session.end)} (estimado)`
								: 'sin sesión abierta'}
						{:else if cl.week.end}
							· se reinicia el {dayHm(cl.week.end)}
						{/if}
					</span>
				</div>
			{/each}
		</div>
		{#if calOpen || (!cl.limits.session && !cl.limits.week)}
			<div class="cal">
				<p class="small muted">
					Anthropic no publica cuánto da cada plan, así que hay que medirlo una vez. Mira en <b>claude.ai › Ajustes › Uso</b> el % y escríbelo aquí,
					<b>en un momento en que solo hayas usado Claude desde el dashboard</b> (si no, el tope sale más bajo de lo real y el % de aquí, más alto).
					{#if cl.session.start && !cl.session.known}
						Esta sesión la abrió el dashboard a las {hm(cl.session.start)}: si desde entonces no has usado Claude en otro sitio, ahora es buen momento para la sesión.
					{:else}
						Lo más fácil es la sesión: por la mañana, cuando el dashboard haya hecho el resumen y tú aún no hayas usado Claude.
					{/if}
					La semana solo si esa semana apenas lo has usado por otro lado; si no, déjala en blanco y verás su gasto en euros.
				</p>
				<div class="cal-row">
					<div class="field">
						<label for="cal-s">% de la sesión</label>
						<input id="cal-s" class="input mono" type="number" min="1" max="100" step="1" placeholder="p. ej. 18" bind:value={calSession} />
					</div>
					<div class="field">
						<label for="cal-w">% de la semana</label>
						<input id="cal-w" class="input mono" type="number" min="1" max="100" step="1" placeholder="p. ej. 35" bind:value={calWeek} />
					</div>
				</div>
				<p class="small muted">
					Y cuándo se reinicia cada una (lo pone ahí mismo). La sesión de 5 h empieza con tu primer mensaje en cualquier sitio (claude.ai, el móvil…), no solo en el
					dashboard: sin esto, la de aquí se adivina y se descuadra.
				</p>
				<div class="cal-row">
					<div class="field">
						<label for="cal-r">La sesión, a las</label>
						<input id="cal-r" class="input mono" type="time" bind:value={calReset} />
					</div>
					<div class="field">
						<label for="cal-wd">La semana, el</label>
						<select id="cal-wd" class="input" bind:value={calWeekDay}>
							<option value={0}>—</option>
							{#each DAYS as d, i}<option value={i + 1}>{d}</option>{/each}
						</select>
					</div>
					<div class="field">
						<label for="cal-wt">a las</label>
						<input id="cal-wt" class="input mono" type="time" bind:value={calWeekTime} />
					</div>
					<button class="btn btn-dark" disabled={!canCalibrate} onclick={calibrate}><Icon name="check" size={16} />Guardar</button>
				</div>
			</div>
		{:else}
			<p class="tiny muted">
				Tope estimado: {cl.limits.session ? `${eur(cl.limits.session * (u.prices.usdEur ?? 0.86))} por sesión` : 'sesión sin calibrar'} · {cl.limits.week
					? `${eur(cl.limits.week * (u.prices.usdEur ?? 0.86))} por semana`
					: 'semana sin calibrar'} (a precio de API).
			</p>
		{/if}
		{/if}
	</section>
{/if}

{#if data.current && data.account !== null}
	<section class="card">
		<h2 class="card-title">Tus cuentas, ahora</h2>
		{#if accError}
			<p class="small muted">{accError}.</p>
		{:else if acc}
			<div class="accounts">
				<div class="acc">
					<span class="a-l">Saldo de Twilio</span>
					{#if acc.twilioBalance}
						<span class="a-v mono">{usd(acc.twilioBalance.amount)}</span>
					{:else}
						<span class="small muted">{acc.twilioBalanceError ?? 'Sin Twilio'}</span>
					{/if}
				</div>
				<div class="acc">
					<span class="a-l">Twilio este mes</span>
					{#if acc.twilioMonth?.total != null}
						<span class="a-v mono">{usd(acc.twilioMonth.total)}</span>
						<span class="small muted">
							{#if acc.twilioMonth.callsMinutes != null}{num(acc.twilioMonth.callsMinutes)} min de llamadas{/if}{#if acc.twilioMonth.numbersPrice}
								· números {usd(acc.twilioMonth.numbersPrice)}{/if}
						</span>
					{:else}
						<span class="small muted">{acc.twilioMonthError ?? 'Sin datos'}</span>
					{/if}
				</div>
				<div class="acc">
					<span class="a-l">ElevenLabs{acc.eleven?.tier ? ` · ${acc.eleven.tier}` : ''}</span>
					{#if acc.eleven?.used != null}
						<span class="a-v mono">{num(acc.eleven.used)}{acc.eleven.limit ? ` / ${num(acc.eleven.limit)}` : ''}</span>
						{#if elevenPct !== null}
							<span class="meter" role="meter" aria-valuenow={elevenPct} aria-valuemin={0} aria-valuemax={100} aria-label="Créditos de ElevenLabs usados"><span style="width: {elevenPct}%"></span></span>
						{/if}
						<span class="small muted">créditos usados{acc.eleven.resetAt ? ` · se renuevan el ${new Date(acc.eleven.resetAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}` : ''}</span>
					{:else}
						<span class="small muted">{acc.elevenError ?? 'Sin datos'}</span>
					{/if}
				</div>
			</div>
		{/if}
	</section>
{/if}

<section class="card">
	<div class="card-head">
		<h2 class="card-title">Por día</h2>
		{#if hasSub}
			<div class="seg" role="group" aria-label="Qué ver">
				<button class:on={series === 'paid'} aria-pressed={series === 'paid'} onclick={() => (series = 'paid')}>Gasto real</button>
				<button class:on={series === 'subscription'} aria-pressed={series === 'subscription'} onclick={() => (series = 'subscription')}>Suscripción</button>
			</div>
		{/if}
	</div>
	{#if max === 0}
		<p class="small muted empty">Nada este mes todavía.</p>
	{:else}
		<div class="chart" role="img" aria-label="{series === 'paid' ? 'Gasto real' : 'Equivalente de la suscripción'} por día de {monthName(u.month)}" onmouseleave={() => (hover = null)}>
			<div class="readout small" aria-live="polite">
				{#if hovered}
					<b>{new Date(`${hovered.date}T12:00`).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric' })}</b>
					<span class="mono">{usd(hovered[series])}</span>
					{#if detail(hovered)}<span class="muted">{detail(hovered)}</span>{/if}
				{:else}
					<span class="muted">Máximo en un día: <span class="mono">{usd(max)}</span></span>
				{/if}
			</div>
			<div class="bars" style="--n: {u.days.length}">
				{#each u.days as d, i (d.date)}
					<button
						class="bar"
						class:on={hover === i}
						onmouseenter={() => (hover = i)}
						onfocus={() => (hover = i)}
						onblur={() => (hover = null)}
						aria-label="{d.date}: {usd(d[series])}"
					>
						<span class="fill {series}" style="height: {max ? Math.max(d[series] > 0 ? 2 : 0, (d[series] / max) * 100) : 0}%"></span>
					</button>
				{/each}
			</div>
			<div class="axis small muted mono" style="--n: {u.days.length}" aria-hidden="true">
				{#each u.days as d, i (d.date)}
					<span>{i === 0 || dayNum(d.date) % 5 === 0 ? dayNum(d.date) : ''}</span>
				{/each}
			</div>
		</div>
	{/if}
</section>

<div class="grid2">
	<section class="card">
		<h2 class="card-title">Por uso</h2>
		{#if u.bySource.length}
			<ul class="rows">
				{#each allSources ? bySourceSorted : bySourceSorted.slice(0, topN) as s (s.source)}
					<li>
						<div class="r-main">
							<span class="r-t">{s.label}</span>
							<span class="small muted">{s.count} {s.count === 1 ? 'vez' : 'veces'}{detail(s) ? ` · ${detail(s)}` : ''}</span>
						</div>
						<div class="r-num">
							{#if s.paid > 0 || s.subscription === 0}<span class="mono">{usd(s.paid)}</span>{/if}
							{#if s.subscription > 0}<span class="mono sub" title="Con tu suscripción (equivalente API)">{usd(s.subscription)} susc.</span>{/if}
						</div>
					</li>
				{/each}
			</ul>
			{#if bySourceSorted.length > topN}
				<button class="more" onclick={() => (allSources = !allSources)}>{allSources ? 'Ver menos' : `Ver los ${bySourceSorted.length}`}</button>
			{/if}
		{:else}
			<p class="small muted">Nada este mes todavía.</p>
		{/if}
	</section>

	<section class="card">
		<h2 class="card-title">Por servicio</h2>
		{#if u.byService.length}
			<ul class="rows">
				{#each u.byService as s (s.service)}
					<li>
						<div class="r-main">
							<span class="r-t">{s.label}</span>
							<span class="small muted">{detail(s) || '—'}</span>
						</div>
						<div class="r-num">
							{#if s.paid > 0 || s.subscription === 0}<span class="mono">{usd(s.paid)}</span>{/if}
							{#if s.subscription > 0}<span class="mono sub">{usd(s.subscription)} susc.</span>{/if}
						</div>
					</li>
				{/each}
			</ul>
			{#if u.pendingPhone}
				<p class="tiny muted note">Twilio pone el precio unos minutos después de colgar: {u.pendingPhone === 1 ? 'una llamada está' : `${u.pendingPhone} llamadas están`} aún sin precio.</p>
			{/if}
		{:else}
			<p class="small muted">Nada este mes todavía.</p>
		{/if}
	</section>
</div>

<section class="card">
	<h2 class="card-title">Últimos usos</h2>
	{#if u.recent.length}
		<ul class="rows uses">
			{#each allRecent ? u.recent : u.recent.slice(0, 8) as r (r.ref)}
				{@const rec = gone.includes(r.ref) ? null : data.recordings[r.ref]}
				<li class:open={playing === r.ref}>
					<div class="r-main">
						<span class="r-t">{r.label} <span class="small muted mono">· {when(r.at)}</span></span>
						<span class="small muted">{detail(r) || '—'}{r.pendingPhone ? ' · precio del teléfono pendiente' : ''}</span>
						{#if rec}
							<button class="listen" aria-expanded={playing === r.ref} onclick={() => (playing = playing === r.ref ? null : r.ref)}>
								<Icon name={playing === r.ref ? 'close' : 'play'} size={13} />
								{playing === r.ref ? 'Cerrar' : 'Escuchar'} <span class="mono">{clock(rec.seconds)}</span>
							</button>
						{/if}
					</div>
					<div class="r-num">
						{#if r.paid > 0}<span class="mono">{usd(r.paid)}</span>{/if}
						{#if r.subscription > 0}<span class="mono sub">{usd(r.subscription)} susc.</span>{/if}
					</div>
					{#if rec && playing === r.ref}
						<div class="player">
							<!-- svelte-ignore a11y_media_has_caption -->
							<audio controls autoplay preload="metadata" src="/api/calls/recording/{rec.file}"></audio>
							<div class="p-acts small">
								<a href="/api/calls/recording/{rec.file}?descargar" download>Descargar <span class="muted">({mb(rec.bytes)})</span></a>
								{#if page.data.flags?.mac}
									<button onclick={() => recToMac(rec.file)} disabled={macSent.includes(rec.file)}>{macSent.includes(rec.file) ? 'En tu Mac' : 'Al Mac'}</button>
								{/if}
								{#if confirmDel === r.ref}
									<span class="muted">¿Borrarla?</span>
									<button class="danger" onclick={() => removeRecording(r.ref, rec.file)}>Sí, borrar</button>
									<button onclick={() => (confirmDel = null)}>No</button>
								{:else}
									<button onclick={() => (confirmDel = r.ref)}>Borrar grabación</button>
								{/if}
							</div>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
		{#if u.recent.length > 8}
			<button class="more" onclick={() => (allRecent = !allRecent)}>{allRecent ? 'Ver menos' : `Ver los ${u.recent.length} últimos`}</button>
		{/if}
	{:else}
		<p class="small muted">Aún no hay nada apuntado este mes.</p>
	{/if}
</section>

<section class="card">
	<h2 class="card-title">Precios para estimar</h2>
	<p class="small muted lead">
		Claude y Twilio van con su precio real (lo dan ellos). La transcripción y la voz se calculan con estos precios, en dólares; cámbialos si tu plan es otro. La
		suscripción de Claude cuenta como gasto real fijo cada mes (pon 0 si no tienes).
	</p>
	<div class="prices">
		<div class="field">
			<label for="pr-sub">Suscripción de Claude, al mes (€)</label>
			<input id="pr-sub" class="input mono" type="number" min="0" step="0.01" bind:value={p.subscriptionEur} oninput={() => (dirty = true)} />
		</div>
		<div class="field">
			<label for="pr-fx">Euros por dólar</label>
			<input id="pr-fx" class="input mono" type="number" min="0" step="0.01" bind:value={p.usdEur} oninput={() => (dirty = true)} />
		</div>
		<div class="field">
			<label for="pr-el">ElevenLabs, por 1.000 caracteres</label>
			<input id="pr-el" class="input mono" type="number" min="0" step="0.001" bind:value={p.eleven} oninput={() => (dirty = true)} />
		</div>
		<div class="field">
			<label for="pr-stt">Transcripción, por minuto</label>
			<input id="pr-stt" class="input mono" type="number" min="0" step="0.001" bind:value={p.stt} oninput={() => (dirty = true)} />
		</div>
		<div class="field">
			<label for="pr-tts">Voz de OpenAI (respaldo), por minuto</label>
			<input id="pr-tts" class="input mono" type="number" min="0" step="0.001" bind:value={p.openaiTts} oninput={() => (dirty = true)} />
		</div>
	</div>
	<div class="row-end">
		<button class="btn btn-dark" disabled={!dirty} onclick={savePrices}><Icon name="check" size={16} />Guardar</button>
	</div>
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.card-title {
		margin: 0;
	}
	.card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex-wrap: wrap;
	}
	.lead {
		margin: -4px 0 0;
		line-height: 1.5;
	}
	.months {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.month {
		font-size: 28px;
		min-width: 0;
	}
	.flip :global(svg) {
		transform: scaleX(-1);
	}
	.btn-icon:disabled {
		opacity: 0.35;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 16px;
	}
	.tile {
		gap: 6px;
	}
	.t-l {
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
	}
	.t-v {
		font-size: 40px;
		line-height: 1.05;
		font-variant-numeric: tabular-nums;
	}
	.t-s {
		line-height: 1.45;
	}
	.limits {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.lim {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--chip);
	}
	.lim .a-l {
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
	}
	.lim .a-v {
		font-size: 24px;
	}
	.lim .meter {
		background: var(--card);
	}
	.meter.warn span {
		background: #f2a33c;
	}
	.meter.crit span {
		background: var(--danger);
	}
	.cal {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.cal p {
		margin: 0;
		line-height: 1.5;
	}
	.cal-row {
		display: flex;
		gap: 12px;
		align-items: flex-end;
		flex-wrap: wrap;
	}
	.cal-row .field {
		width: 150px;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		font: inherit;
		cursor: pointer;
	}
	.accounts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}
	.acc {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px 16px;
		border: 1px solid var(--line);
		border-radius: 18px;
		min-width: 0;
	}
	.a-l {
		font-size: 13px;
		color: var(--muted);
	}
	.a-v {
		font-size: 20px;
		font-weight: 600;
	}
	.meter {
		height: 6px;
		border-radius: 99px;
		background: var(--chip);
		overflow: hidden;
	}
	.meter span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.empty {
		margin: 0;
	}
	.chart {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.readout {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
		align-items: baseline;
		min-height: 20px;
	}
	.bars,
	.axis {
		display: grid;
		grid-template-columns: repeat(var(--n, 31), minmax(0, 1fr));
		gap: 2px;
	}
	.bars {
		height: 140px;
		align-items: end;
		border-bottom: 1px solid var(--line);
	}
	.bar {
		all: unset;
		position: relative;
		height: 100%;
		display: flex;
		align-items: flex-end;
		cursor: default;
		border-radius: 4px 4px 0 0;
	}
	.bar.on {
		background: var(--line-soft);
	}
	.bar:focus-visible {
		outline: 2px solid var(--ink);
	}
	.fill {
		display: block;
		width: 100%;
		border-radius: 4px 4px 0 0;
		background: var(--ink);
	}
	.fill.subscription {
		background: var(--muted-2);
	}
	.axis span {
		text-align: center;
		font-size: 10.5px;
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 16px;
		align-items: start;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.rows li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.rows li:first-child {
		border-top: 0;
		padding-top: 0;
	}
	.r-main {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	/* Últimos usos: el reproductor va debajo, a todo el ancho, sin mover el precio */
	.rows.uses li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		column-gap: 12px;
		row-gap: 8px;
	}
	.listen {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-top: 4px;
		border: 1px solid var(--line);
		background: var(--card);
		color: var(--ink);
		border-radius: 99px;
		padding: 4px 10px 4px 8px;
		font-size: 12.5px;
	}
	.listen[aria-expanded='true'] {
		background: var(--ink);
		color: var(--bg);
		border-color: var(--ink);
	}
	.player {
		grid-column: 1 / -1;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 4px 0 2px;
	}
	.player audio {
		width: 100%;
		height: 40px;
	}
	.p-acts {
		display: flex;
		align-items: center;
		gap: 14px;
		flex-wrap: wrap;
	}
	.p-acts a,
	.p-acts button {
		color: var(--ink);
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.p-acts .danger {
		color: var(--danger-ink);
	}
	.r-t {
		font-size: 14.5px;
		font-weight: 500;
	}
	.r-num {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 2px;
		flex-shrink: 0;
		font-size: 14px;
		font-variant-numeric: tabular-nums;
	}
	.sub {
		font-size: 12px;
		color: var(--muted);
	}
	.note {
		margin: 0;
	}
	.more {
		align-self: flex-start;
		border: 0;
		background: transparent;
		color: var(--muted);
		font-size: 13px;
		padding: 0;
	}
	.prices {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 12px;
	}
	.row-end {
		display: flex;
		justify-content: flex-end;
	}
	@media (max-width: 899px) {
		.tiles,
		.accounts,
		.grid2,
		.prices,
		.limits {
			grid-template-columns: minmax(0, 1fr);
		}
		.t-v {
			font-size: 34px;
		}
		.bars {
			height: 110px;
		}
	}
</style>
