<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import TimeChart from '#lib/components/TimeChart.svelte';
	import WidgetNote from '#lib/components/WidgetNote.svelte';
	import { uptime } from '#lib/fmt.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	const d = $derived(data.drive);
	const h = $derived(data.history);
	const health = $derived(d?.health ?? null);
	const f = $derived(h?.forecast ?? null);

	const RANGES = [['24h', '24 h'], ['7d', '7 días'], ['30d', '30 días'], ['1a', '1 año']] as const;
	const href = (disk: string, range: string, space = data.spaceOf?.id ?? '') => `/casa/discos?${new URLSearchParams({ disco: disk, rango: range, ...(space ? { espacio: space } : {}) })}`;

	// Los discos se miden en múltiplos de 1000, como en su etiqueta
	const num = (n: number, dec = 0) => n.toLocaleString('es-ES', { maximumFractionDigits: dec });
	const size = (n: number) => (n >= 1e12 ? `${num(n / 1e12, n < 1e13 ? 1 : 0)} TB` : n >= 1e9 ? `${num(n / 1e9, n < 1e10 ? 1 : 0)} GB` : `${num(n / 1e6)} MB`);
	const deg = (n: number) => `${num(n)} °C`;
	const pct = (n: number) => `${num(n, 1)} %`;
	const fmt = (o: Intl.DateTimeFormatOptions) => (t: number) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...o }).format(t);
	const dayMonth = fmt({ day: 'numeric', month: 'short' });
	const fullDay = fmt({ weekday: 'short', day: 'numeric', month: 'short' });
	const hour = fmt({ hour: '2-digit', minute: '2-digit' });
	const moment = fmt({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
	const at = (iso: string) => Date.parse(iso);

	const wear = $derived((h?.days ?? []).filter((x) => x.used != null).map((x) => ({ t: at(x.date), v: x.used! })));
	const written = $derived((h?.written ?? []).map((x) => ({ t: at(x.date), v: x.bytes })));
	const table = $derived([...(h?.days ?? [])].reverse().slice(0, 30));
	const bytesOn = $derived(new Map((h?.written ?? []).map((x) => [x.date, x.bytes])));
	const left = (days: number) => (days <= 0 ? 'Ya ha llegado' : days < 60 ? `${days} días` : days < 730 ? `${Math.round(days / 30.4)} meses` : `${num(days / 365, 1)} años`);
	const range = $derived(h?.temps.length ? { lo: Math.min(...h.temps.map((p) => p.lo)), hi: Math.max(...h.temps.map((p) => p.hi)) } : null);
	const maxWriter = $derived(Math.max(1, ...(data.who?.list ?? []).map((w) => w.today ?? w.perDay ?? 0)));
	const BASIS = { recent: 'media de los últimos días', boot: 'media desde el arranque', life: 'media de toda su vida' };
	// Los servicios de Proxmox, dichos para saber qué son
	const UNIT: Record<string, string> = {
		pvescheduler: 'copias programadas',
		pvedaemon: 'tareas lanzadas desde la web',
		'pve-cluster': 'configuración del clúster',
		pvestatd: 'estado de las máquinas',
		rrdcached: 'gráficas de Proxmox',
		'systemd-journald': 'registros del sistema',
		rsyslog: 'registros del sistema',
		'pve-firewall': 'cortafuegos',
		'disk-agent': 'este agente',
		session: 'lo que haces en la terminal',
		otros: 'otros procesos'
	};
	const tone = (p: number) => (p >= 95 ? 'crit' : p >= 85 ? 'warn' : '');
	const worn = $derived((health?.percentage_used ?? 0) >= 80);

	const update = $derived(`scp ~/dash/disk-agent/disk-agent.py root@${data.agentHost}:/opt/disk-agent/\nssh root@${data.agentHost} systemctl restart disk-agent`);
	async function copy() {
		try {
			await navigator.clipboard.writeText(update);
			ui.toast('Copiado');
		} catch {
			ui.toast('No se ha podido copiar');
		}
	}
</script>

<svelte:head><title>Discos · Casa</title></svelte:head>

<a class="back small" href="/casa#homelab"><Icon name="back" size={14} />Casa</a>
<h1 class="serif">Discos</h1>

{#if !data.configured}
	<section class="card"><WidgetNote status="off" text="Configura DISKS_URL y DISKS_TOKEN (disk-agent en el Proxmox)" /></section>
{:else if !d || !h}
	<section class="card"><WidgetNote status="error" text="disk-agent no está dando los discos ahora mismo. Lo guardado no se pierde." /></section>
{:else}
	{#if data.drives.length > 1}
		<nav class="pick" aria-label="Disco">
			{#each data.drives as x (x.name)}
				<a class="pill" class:on={x.name === d.name} aria-current={x.name === d.name ? 'page' : undefined} href={href(x.name, data.range)} data-sveltekit-noscroll translate="no">{x.name}</a>
			{/each}
		</nav>
	{/if}

	<div class="g">
		<section class="card wide" aria-label="Resumen">
			<div class="card-head"><h2 class="card-title" translate="no">{d.name} <span class="muted model">{d.model ?? ''}</span></h2></div>
			<div class="sum">
				<div><span class="lbl">Temperatura</span><span class="serif big">{d.temp != null ? deg(d.temp) : '—'}</span><span class="tiny muted">{d.standby ? 'en reposo' : `aviso a ${h.hot} °C`}</span></div>
				{#if health?.percentage_used != null}
					<div><span class="lbl">Desgaste</span><span class="serif big" class:bad={worn}>{health.percentage_used} %</span><span class="tiny muted">de la vida calculada</span></div>
				{/if}
				{#if health?.written_bytes}
					<div><span class="lbl">Escrito en total</span><span class="serif big">{size(health.written_bytes)}</span><span class="tiny muted">{health.power_on_hours ? `en ${uptime(health.power_on_hours * 3600)} encendido` : ''}</span></div>
				{/if}
				{#if f?.perDay != null}
					<div><span class="lbl">Se escribe al día</span><span class="serif big">{size(f.perDay)}</span><span class="tiny muted">{BASIS[f.basis]}</span></div>
				{/if}
				{#if f?.daysLeft != null && f.basis !== 'life'}
					<div><span class="lbl">Hasta el 100 %</span><span class="serif big">{left(f.daysLeft)}</span><span class="tiny muted">a este ritmo, aproximado</span></div>
				{/if}
			</div>
			{#if health?.percentage_used != null}
				<p class="small muted note">
					El 100 % es la vida que calcula el fabricante, no el día en que se rompe: puede seguir más tiempo o fallar antes.{#if worn}{' '}<b>Con este desgaste, ten copia de lo que guarda y un recambio pensado.</b>{/if}
				</p>
			{/if}
			{#if data.outdated}
				<div class="up">
					<p class="small"><b>Falta actualizar disk-agent en el Proxmox</b> para saber cuánto se escribe, a qué ritmo se gasta y quién lo hace. Desde la máquina del dashboard:</p>
					<pre class="mono" translate="no">{update}</pre>
					<button class="btn btn-soft btn-sm" onclick={copy}>Copiar</button>
				</div>
			{/if}
		</section>

		<section class="card wide" aria-label="Temperatura">
			<div class="card-head">
				<h2 class="card-title">Temperatura</h2>
				<nav class="seg" aria-label="Periodo">
					{#each RANGES as [id, name] (id)}
						<a href={href(d.name, id)} aria-current={data.range === id ? 'true' : undefined} data-sveltekit-noscroll>{name}</a>
					{/each}
				</nav>
			</div>
			{#if h.temps.length > 1 && range}
				<p class="small muted">Entre {deg(range.lo)} y {deg(range.hi)}.{#if data.range !== '24h'}{' '}<span>La franja va de la mínima a la máxima.</span>{/if}</p>
				<TimeChart
					points={h.temps}
					step={h.step}
					label={`Temperatura de ${d.name}: entre ${deg(range.lo)} y ${deg(range.hi)}`}
					format={deg}
					when={data.range === '1a' ? fullDay : moment}
					tick={data.range === '24h' ? hour : dayMonth}
					mark={{ v: h.hot, text: `aviso ${h.hot} °C` }}
					H={260}
				/>
			{:else}
				<p class="small muted">Se guarda una lectura cada 5 minutos. En un rato empieza a verse la línea.</p>
			{/if}
		</section>

		{#if health?.percentage_used != null}
			<section class="card" aria-label="Desgaste">
				<div class="card-head"><h2 class="card-title">Desgaste</h2></div>
				{#if wear.length > 1}
					<TimeChart points={wear} step={86_400_000} label={`Desgaste de ${d.name}: del ${wear[0].v} al ${wear.at(-1)!.v} %`} format={pct} when={fullDay} tick={dayMonth} />
				{:else}
					<p class="small muted">Se apunta cada día desde hoy: {health.percentage_used} %. Mañana empieza la línea.</p>
				{/if}
			</section>
		{/if}
		<section class="card" class:wide={health?.percentage_used == null} aria-label="Escrito cada día">
			<div class="card-head"><h2 class="card-title">Escrito cada día</h2></div>
			{#if written.length}
				<TimeChart kind="bar" zero points={written} step={86_400_000} label={`Datos escritos en ${d.name} cada día`} format={size} when={fullDay} tick={dayMonth} />
			{:else}
				<p class="small muted">{data.outdated ? 'Sale en cuanto actualices disk-agent.' : 'Se está contando. Sale en unos minutos.'}</p>
			{/if}
		</section>

		{#if data.who?.list.length}
			{@const who = data.who}
			<section class="card wide" aria-label="Quién escribe en este disco">
				<div class="card-head"><h2 class="card-title">Quién escribe en este disco</h2></div>
				<p class="small muted">
					{#if who.total != null}<span>Hoy, {size(who.total)} en total.</span>{#if who.since}{' '}<span>Se cuenta desde las {hour(who.since)}.</span>{/if}{:else}<span>Lo de hoy sale en unos minutos.</span>{/if}{#if who.basis}{' '}<span>{who.basis === 'week' ? 'La media es de la última semana.' : 'La media es desde que arrancó el servidor.'}</span>{/if}
				</p>
				<div class="row cols" aria-hidden="true"><span></span><span class="bar"></span><span class="wv">Hoy</span><span class="wa">Media al día</span></div>
				<ul>
					{#each who.list as w (w.id)}
						<li class="row">
							{#if w.name}<span class="wn" translate="no">{w.name}</span>{:else}<span class="wn">{w.id === 'swap' ? 'Memoria de intercambio' : 'El propio servidor o sin identificar'}</span>{/if}
							<span class="track bar"><span style="width: {((w.today ?? w.perDay ?? 0) / maxWriter) * 100}%"></span></span>
							<span class="wv"><span class="sr-only">Hoy</span> <span>{w.today == null ? '—' : size(w.today)}</span></span>
							<span class="wa"><span class="sr-only">Media al día</span> <span>{w.perDay == null ? '—' : size(w.perDay)}</span></span>
						</li>
					{/each}
				</ul>
				{#if who.list.some((w) => w.id === 'host')}
					<div class="units">
						<h3>Qué escribe el propio servidor</h3>
						{#if data.units.length}
							<p class="small muted">Por servicio y contando todos los discos, así que puede no sumar lo mismo que arriba.</p>
							<ul>
								{#each data.units as u (u.id)}
									<li class="row u">
										<span class="wn"><span class="mono" translate="no">{u.id}</span>{#if UNIT[u.id]}{' '}<span class="muted">{UNIT[u.id]}</span>{/if}</span>
										<span class="wv"><span class="sr-only">Hoy</span> <span>{u.today == null ? '—' : size(u.today)}</span></span>
										<span class="wa"><span class="sr-only">Media al día</span> <span>{u.perDay == null ? '—' : size(u.perDay)}</span></span>
									</li>
								{/each}
							</ul>
						{:else}
							<p class="small muted">{data.outdated ? 'Sale al actualizar disk-agent.' : 'Se está contando. Sale en unos minutos.'}</p>
						{/if}
					</div>
				{/if}
			</section>
		{/if}

		{#if table.length}
			<details class="card wide">
				<summary class="card-title">Día a día</summary>
				<div class="scroll">
					<table>
						<thead><tr><th>Día</th><th>Mínima</th><th>Media</th><th>Máxima</th>{#if health?.percentage_used != null}<th>Desgaste</th><th>Escrito</th>{/if}</tr></thead>
						<tbody>
							{#each table as r (r.date)}
								<tr>
									<td>{fullDay(at(r.date))}</td>
									<td>{r.tmin != null ? deg(r.tmin) : '—'}</td>
									<td>{r.tavg != null ? deg(r.tavg) : '—'}</td>
									<td>{r.tmax != null ? deg(r.tmax) : '—'}</td>
									{#if health?.percentage_used != null}<td>{r.used != null ? `${r.used} %` : '—'}</td><td>{bytesOn.has(r.date) ? size(bytesOn.get(r.date)!) : '—'}</td>{/if}
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</details>
		{/if}
	</div>
{/if}

{#if data.space.length}
	<section class="card" id="espacio" aria-label="Espacio ocupado">
		<div class="card-head"><h2 class="card-title">Espacio ocupado</h2></div>
		<p class="small muted">Te aviso al 85 % y otra vez al 95 %.</p>
		<ul class="space">
			{#each data.space as x (x.id)}
				<li>
					<a class="wn" href={href(d?.name ?? '', data.range, x.id)} aria-current={x.id === data.spaceOf?.id ? 'true' : undefined} data-sveltekit-noscroll>
						{#if x.root}<span>Disco raíz</span>{:else}<span translate="no">{x.name}</span>{/if}
					</a>
					<span class="track"><span class={tone(x.pct)} style="width: {x.pct}%"></span></span>
					<span class="wv" class:bad={x.pct >= 95}>{pct(x.pct)}</span>
					<span class="tiny muted free">{size(x.total - x.used)} libres{#if x.fullIn !== null}<span aria-hidden="true">{' · '}</span><span>se llena en {left(x.fullIn)} a este ritmo</span>{/if}</span>
				</li>
			{/each}
		</ul>
		{#if data.spaceOf && data.spaceOf.points.length > 1}
			<h3>{data.spaceOf.id.endsWith(':/') ? 'Disco raíz' : data.spaceOf.name}</h3>
			<TimeChart points={data.spaceOf.points} step={data.spaceOf.step} label="Espacio ocupado con el tiempo" format={pct} when={moment} tick={dayMonth} mark={{ v: 85, text: 'aviso 85 %' }} />
		{:else}
			<p class="small muted">Se guarda una lectura cada hora. Mañana ya se ve la línea.</p>
		{/if}
	</section>
{/if}

<style>
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.back {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--muted);
		text-decoration: none;
	}
	#espacio {
		scroll-margin-top: 20px;
	}
	h3 {
		margin: 22px 0 6px;
		font-size: 14px;
	}
	.units {
		border-top: 1px solid var(--line-soft);
		margin-top: 20px;
	}
	.row {
		display: grid;
		grid-template-columns: minmax(0, 200px) minmax(0, 1fr) 72px 92px;
		gap: 14px;
		align-items: center;
	}
	.row.u {
		grid-template-columns: minmax(0, 1fr) 72px 92px;
	}
	.cols {
		margin-bottom: 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.wa {
		text-align: right;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.space a {
		color: inherit;
		text-underline-offset: 3px;
	}
	.space a[aria-current] {
		font-weight: 600;
		text-decoration: none;
	}
	.free {
		grid-column: 2 / -1;
		margin-top: -4px;
	}
	.track .warn {
		background: #f2a33c;
	}
	.track .crit {
		background: var(--danger);
	}
	.wv.bad {
		color: var(--danger-ink);
		font-weight: 600;
	}
	.pick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.pick .pill {
		text-decoration: none;
		font-family: var(--font-mono);
		background: var(--card);
	}
	.pick .on {
		background: var(--ink);
		color: var(--bg);
	}
	.g {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px;
		align-items: start;
	}
	.wide {
		grid-column: 1 / -1;
	}
	.model {
		font-weight: 400;
		font-size: 13px;
	}
	.sum {
		display: flex;
		flex-wrap: wrap;
		gap: 20px 40px;
	}
	.sum div {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.lbl {
		font-size: 12px;
		color: var(--muted);
	}
	.big {
		font-size: 34px;
		line-height: 1;
		white-space: nowrap;
	}
	.big.bad {
		color: var(--danger-ink);
	}
	p {
		margin: 0 0 12px;
		line-height: 1.5;
	}
	.note {
		margin: 18px 0 0;
		max-width: 70ch;
	}
	.up {
		margin-top: 18px;
		padding: 16px;
		border: 1px solid var(--line);
		border-radius: 20px;
	}
	pre {
		margin: 0 0 12px;
		padding: 12px;
		background: var(--chip);
		border-radius: 12px;
		font-size: 12px;
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.seg a {
		border-radius: 9px;
		padding: 8px 12px;
		font-size: 13px;
		color: var(--ink);
		text-decoration: none;
		white-space: nowrap;
	}
	.seg a[aria-current] {
		background: var(--ink);
		color: var(--bg);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
	}
	li {
		display: grid;
		grid-template-columns: minmax(0, 200px) minmax(0, 1fr) 72px;
		gap: 14px;
		align-items: center;
		font-size: 14px;
	}
	.wn {
		overflow-wrap: anywhere;
		line-height: 1.35;
	}
	.track {
		height: 8px;
		border-radius: 99px;
		background: var(--heat-0);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--ink);
		border-radius: 99px;
	}
	.wv {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	summary {
		cursor: pointer;
	}
	.scroll {
		overflow-x: auto;
		margin-top: 14px;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		text-align: right;
		padding: 8px 10px;
		border-top: 1px solid var(--line-soft);
		white-space: nowrap;
	}
	th {
		color: var(--muted);
		font-weight: 500;
		border-top: 0;
	}
	th:first-child,
	td:first-child {
		text-align: left;
		padding-left: 0;
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.g {
			grid-template-columns: minmax(0, 1fr);
		}
		.sum {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: 20px;
		}
		.big {
			font-size: 30px;
		}
		.card-head {
			flex-wrap: wrap;
			gap: 10px;
		}
		li {
			grid-template-columns: minmax(0, 110px) minmax(0, 1fr) 64px;
			gap: 10px;
		}
		.row,
		.row.u {
			grid-template-columns: minmax(0, 1fr) 64px 84px;
			gap: 8px 10px;
		}
		.row .bar {
			grid-row: 2;
			grid-column: 1 / -1;
		}
		.cols .bar {
			display: none;
		}
	}
</style>
