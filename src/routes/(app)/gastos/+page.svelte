<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from '#lib/components/Icon.svelte';
	import WidgetNote from '#lib/components/WidgetNote.svelte';
	import { money, monthLabel } from '#lib/fmt.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();
	const g = $derived(data.gastos.status === 'ok' ? data.gastos.data : null);
	const cur = $derived(g?.moneda ?? 'EUR');
	// Con el ojo cerrado no se ve ninguna cantidad (para enseñar la pantalla)
	const hidden = () => `•••• ${cur === 'EUR' ? '€' : cur}`;
	const eur = (n: number) => (ui.hideMoney ? hidden() : money(n, cur));
	const eur0 = (n: number) => (ui.hideMoney ? hidden() : money(n, cur, true));
	const LAST = 6;
	let showAll = $state(false);

	const shift = (ym: string, n: number) => {
		const [y, m] = ym.split('-').map(Number);
		const d = new Date(Date.UTC(y, m - 1 + n, 1));
		return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
	};
	// Los enlaces conservan el filtro de cuenta (por defecto, todas)
	const href = (month: string, sin = data.sin) => {
		const q = new URLSearchParams();
		if (month !== data.now) q.set('m', month);
		if (!sin) q.set('todas', '1');
		const s = q.toString();
		return s ? `/gastos?${s}` : '/gastos';
	};
	const prevHref = $derived(href(shift(data.month, -1)));
	const nextHref = $derived(data.month < data.now ? href(shift(data.month, 1)) : null);

	// «2 nov»; con el año si no es el actual («3 oct 2027»)
	const fmtDay = (d: string) => {
		const [y, m, day] = d.split('-').map(Number);
		const s = `${day} ${monthLabel(`2000-${String(m).padStart(2, '0')}`, true)}`;
		return String(y) === data.now.slice(0, 4) ? s : `${s} ${y}`;
	};
	const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
	const pct = (n: number) => String(n).replace('.', ',');
	const FREQ: Record<string, string> = { semana: 'cada semana', dos_semanas: 'cada 2 semanas', mes: 'al mes', dos_meses: 'cada 2 meses', anio: 'al año' };

	// Comparación con el mes pasado (a estas alturas si es el mes en curso; entero si no)
	const versus = $derived.by(() => {
		if (!g) return null;
		const base = g.esActual ? (g.anterior.hastaHoy ?? 0) : g.anterior.gastos;
		if (!base) return null;
		const diff = g.gastos - base;
		return { base, diff, pct: Math.round((diff / base) * 100) };
	});

	// ---- Gráfica del acumulado (este mes contra el anterior) ----
	let w = $state(600);
	const H = 190;
	const PAD = { l: 8, r: 8, t: 12, b: 22 };
	let hover = $state<number | null>(null);
	const chart = $derived.by(() => {
		if (!g) return null;
		const days = Math.max(g.acumuladoAnterior.length, 28, new Date(Number(g.mes.slice(0, 4)), Number(g.mes.slice(5, 7)), 0).getDate());
		const max = Math.max(1, ...g.acumulado, ...g.acumuladoAnterior) * 1.08;
		const x = (i: number) => PAD.l + (i / Math.max(1, days - 1)) * (w - PAD.l - PAD.r);
		const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
		const path = (vals: number[]) => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
		return { days, x, y, max, now: path(g.acumulado), prev: path(g.acumuladoAnterior) };
	});
	function onMove(e: PointerEvent) {
		if (!chart) return;
		const r = (e.currentTarget as SVGElement).getBoundingClientRect();
		const i = Math.round(((e.clientX - r.left - PAD.l) / (r.width - PAD.l - PAD.r)) * (chart.days - 1));
		hover = Math.max(0, Math.min(chart.days - 1, i));
	}

	// ---- Barras de los últimos meses ----
	let barHover = $state<number | null>(null);
	const trendMax = $derived(g ? Math.max(1, ...g.tendencia.map((t) => Math.max(t.gastos, t.ingresos))) : 1);

	// ---- Categorías: de qué va el dinero ----
	// Las 5 que más se llevan, con color (siempre en el mismo orden); el resto, en gris como «Otras»
	const TOP_CATS = 5;
	const catColor = (i: number) => (i < TOP_CATS ? `var(--cat-${i + 1})` : 'var(--cat-other)');
	const segments = $derived.by(() => {
		if (!g) return [];
		const total = g.porCategoria.reduce((a, c) => a + c.total, 0) || 1;
		const top = g.porCategoria.slice(0, TOP_CATS).map((c, i) => ({ nombre: c.nombre, total: c.total, pct: (c.total / total) * 100, color: catColor(i) }));
		const rest = g.porCategoria.slice(TOP_CATS);
		if (rest.length) {
			const t = rest.reduce((a, c) => a + c.total, 0);
			top.push({ nombre: rest.length === 1 ? rest[0].nombre : `Otras (${rest.length})`, total: t, pct: (t / total) * 100, color: 'var(--cat-other)' });
		}
		return top;
	});
	let segHover = $state<number | null>(null);

	let openCat = $state<string | null>(null);
	let openSub = $state<string | null>(null);
	const SHOW_BIG = 5;
	// Los gastos más gordos de la categoría abierta (o de su subcategoría)
	const bigOf = (cat: string, sub: string | null) =>
		(g?.ultimos ?? [])
			.filter((m) => !m.ingreso && m.categoria === cat && (sub === null || (m.subcategoria ?? 'Otros') === sub))
			.sort((a, b) => b.cantidad - a.cantidad);
	function toggleCat(name: string) {
		openCat = openCat === name ? null : name;
		openSub = null;
	}
</script>

<svelte:head><title>Gastos · dash.</title></svelte:head>

<div class="top">
	<h1 class="serif">Gastos</h1>
	<nav class="months" aria-label="Mes">
		<a class="btn btn-icon btn-soft" href={prevHref} aria-label="Mes anterior"><Icon name="back" /></a>
		<span class="cur">{cap(monthLabel(data.month))}</span>
		{#if nextHref}
			<a class="btn btn-icon btn-soft" href={nextHref} aria-label="Mes siguiente"><Icon name="next" /></a>
		{:else}
			<span class="btn btn-icon btn-soft disabled" aria-hidden="true"><Icon name="next" /></span>
		{/if}
		{#if g?.cuentaExcluible}
			<a
				class="btn btn-soft acc"
				class:on={g.excluyendo}
				href={href(data.month, !g.excluyendo)}
				title={g.excluyendo ? 'Volver a contar todas las cuentas' : `Quitar ${g.cuentaExcluible} de todo lo de esta página`}
				data-sveltekit-noscroll
			>
				{#if g.excluyendo}<Icon name="check" size={15} />{/if}{g.botonExcluir}<span class="sr-only">{g.excluyendo ? ' (activado)' : ''}</span>
			</a>
		{/if}
		<button
			class="btn btn-icon btn-soft eye"
			onclick={() => ui.toggleMoney()}
			aria-pressed={ui.hideMoney}
			aria-label={ui.hideMoney ? 'Enseñar las cantidades' : 'Ocultar las cantidades'}
			title={ui.hideMoney ? 'Enseñar las cantidades' : 'Ocultar las cantidades'}
		>
			<Icon name={ui.hideMoney ? 'eye-off' : 'eye'} />
		</button>
	</nav>
</div>

{#if data.gastos.status === 'off'}
	<section class="card"><WidgetNote status="off" text={data.gastos.hint} /></section>
{:else if data.gastos.status === 'error'}
	<section class="card"><WidgetNote status="error" text={data.gastos.message} /></section>
{:else if g}
	{#if g.tokenDias !== null && g.tokenDias <= 30}
		<div class="warn">
			<Icon name="key" size={16} />
			<span>El token de tu web de gastos caduca {g.tokenDias <= 0 ? 'hoy' : `en ${g.tokenDias} ${g.tokenDias === 1 ? 'día' : 'días'}`}: genera uno nuevo en sus Ajustes y cámbialo en GASTOS_TOKEN.</span>
		</div>
	{/if}

	<div class="g">
		<!-- Resumen y acumulado -->
		<section class="card s8 hero" aria-label="Resumen del mes">
			<div class="nums">
				<div class="main">
					<span class="lbl">{g.esActual ? 'Llevas gastado este mes' : `Gastado en ${monthLabel(g.mes)}`}</span>
					<span class="serif huge">{eur(g.gastos)}</span>
					{#if versus}
						<span class="cmp" class:up={versus.diff > 0} class:down={versus.diff < 0}>
							<Icon name="arrow-up" size={14} />
							{eur(Math.abs(versus.diff))} {versus.diff > 0 ? 'más' : 'menos'} que {g.esActual ? 'a estas alturas del mes pasado' : `en ${monthLabel(g.anterior.mes)}`}
							({versus.pct > 0 ? '+' : ''}{versus.pct}%)
						</span>
					{/if}
				</div>
				<div class="side-nums">
					<div><span class="lbl">Ingresos</span><span class="mono v">{eur(g.ingresos)}</span></div>
					<div><span class="lbl">Balance</span><span class="mono v" class:neg={g.balance < 0}>{g.balance > 0 && !ui.hideMoney ? '+' : ''}{eur(g.balance)}</span></div>
					<div><span class="lbl">Movimientos</span><span class="mono v">{g.movimientos}</span></div>
				</div>
			</div>

			{#if chart && (g.acumulado.length || g.acumuladoAnterior.length)}
				<div class="legend" aria-hidden="true">
					<span><i class="sw now"></i>{g.esActual ? 'Este mes' : monthLabel(g.mes, true)}</span>
					<span><i class="sw prev"></i>{monthLabel(g.anterior.mes, true)}</span>
				</div>
				<div class="chart" bind:clientWidth={w}>
					<svg
						width={w}
						height={H}
						role="img"
						data-i18n
						aria-label="Gasto acumulado día a día: {eur0(g.gastos)} este mes frente a {eur0(g.anterior.gastos)} el anterior"
						onpointermove={onMove}
						onpointerleave={() => (hover = null)}
					>
						{#each [0.5, 1] as f}
							<line class="grid" x1={PAD.l} x2={w - PAD.r} y1={chart.y((chart.max / 1.08) * f)} y2={chart.y((chart.max / 1.08) * f)} />
							<text class="axis" x={w - PAD.r} y={chart.y((chart.max / 1.08) * f) - 4} text-anchor="end">{eur0((chart.max / 1.08) * f)}</text>
						{/each}
						<line class="base" x1={PAD.l} x2={w - PAD.r} y1={H - PAD.b} y2={H - PAD.b} />
						{#each [1, 10, 20, chart.days] as d}
							<text class="axis" x={chart.x(d - 1)} y={H - 6} text-anchor={d === 1 ? 'start' : d === chart.days ? 'end' : 'middle'}>{d}</text>
						{/each}
						<path class="line prev" d={chart.prev} />
						<path class="line now" d={chart.now} />
						{#if g.acumulado.length}
							{@const i = g.acumulado.length - 1}
							<circle class="dot" cx={chart.x(i)} cy={chart.y(g.acumulado[i])} r="4" />
						{/if}
						{#if hover !== null}
							<line class="cross" x1={chart.x(hover)} x2={chart.x(hover)} y1={PAD.t} y2={H - PAD.b} />
							{#if g.acumulado[hover] !== undefined}<circle class="dot" cx={chart.x(hover)} cy={chart.y(g.acumulado[hover])} r="4" />{/if}
							{#if g.acumuladoAnterior[hover] !== undefined}<circle class="dot prev" cx={chart.x(hover)} cy={chart.y(g.acumuladoAnterior[hover])} r="4" />{/if}
						{/if}
					</svg>
					{#if hover !== null}
						<div class="tip" class:left={chart.x(hover) > w / 2} style="left: {chart.x(hover)}px">
							<strong>Día {hover + 1}</strong>
							{#if g.acumulado[hover] !== undefined}<span><i class="sw now"></i>{eur(g.acumulado[hover])}</span>{/if}
							{#if g.acumuladoAnterior[hover] !== undefined}<span><i class="sw prev"></i>{eur(g.acumuladoAnterior[hover])}</span>{/if}
						</div>
					{/if}
				</div>
			{/if}
		</section>

		<!-- Últimos movimientos -->
		<section class="card s4 recent" aria-label="Últimos movimientos">
			<div class="card-head">
				<h2 class="card-title">Últimos movimientos</h2>
				{#if g.ultimos.length}<span class="tiny muted">{g.ultimos.length} en el mes</span>{/if}
			</div>
			{#if !g.ultimos.length}
				<p class="muted small">Nada apuntado en {monthLabel(g.mes)}.</p>
			{:else}
				<ul class="movs compact" class:scroll={showAll}>
					{#each showAll ? g.ultimos : g.ultimos.slice(0, LAST) as m (m.id)}
						<li>
							<span class="d mono tiny">{fmtDay(m.fecha)}</span>
							<span class="what">
								<span class="asunto" translate="no">{m.asunto}</span>
								<span class="tiny muted" translate="no">{m.categoria}{m.subcategoria ? ` · ${m.subcategoria}` : ''}</span>
							</span>
							<span class="mono amt" class:in={m.ingreso}>{ui.hideMoney ? '' : m.ingreso ? '+' : '−'}{eur(m.cantidad)}</span>
						</li>
					{/each}
				</ul>
				{#if g.ultimos.length > LAST}
					<button class="btn btn-sm btn-ghost more" onclick={() => (showAll = !showAll)}>
						{showAll ? 'Ver menos' : `Ver los ${g.ultimos.length}`}
					</button>
				{/if}
			{/if}
		</section>

		<!-- Por categorías -->
		<section class="card s6" aria-label="Por categorías">
			<div class="card-head"><h2 class="card-title">Por categorías</h2></div>
			{#if !g.porCategoria.length}
				<p class="muted small">Sin gastos este mes.</p>
			{:else}
				<div class="split" role="img" aria-label="Reparto del gasto: {segments.map((x) => `${x.nombre} ${pct(Math.round(x.pct * 10) / 10)}%`).join(', ')}">
					{#each segments as x, i}
						<!-- svelte-ignore a11y_no_static_element_interactions -->
						<span
							class="seg"
							class:dim={segHover !== null && segHover !== i}
							style="flex: {x.pct} 1 0; background: {x.color}"
							onpointerenter={() => (segHover = i)}
							onpointerleave={() => (segHover = null)}
						></span>
					{/each}
				</div>
				<p class="tiny muted split-info">
					{#if segHover !== null && segments[segHover]}
						{@const x = segments[segHover]}
						<strong>{x.nombre}</strong>: {eur(x.total)} · {pct(Math.round(x.pct * 10) / 10)}%
					{:else}
						Toca una categoría para ver sus subcategorías y sus gastos más grandes
					{/if}
				</p>
				<ul class="cats">
					{#each g.porCategoria as c, i}
						<li>
							<button class="cat" onclick={() => toggleCat(c.nombre)} aria-expanded={openCat === c.nombre}>
								<span class="name"><i class="dot" style="background: {catColor(i)}"></i><span translate="no">{c.nombre}</span></span>
								<span class="mono">{eur(c.total)}</span>
								<span class="bar"><span style="width: {(c.total / g.porCategoria[0].total) * 100}%; background: {catColor(i)}"></span></span>
								<span class="tiny muted">{pct(c.pct)}% · {c.n} {c.n === 1 ? 'movimiento' : 'movimientos'}</span>
							</button>
							{#if openCat === c.nombre}
								{@const big = bigOf(c.nombre, openSub)}
								<div class="open">
									{#if c.subs.length > 1 || (c.subs[0] && c.subs[0].nombre !== 'Otros')}
										<div class="subs" role="group" aria-label="Subcategorías de {c.nombre}">
											{#each c.subs as sub}
												<button class="sub" class:on={openSub === sub.nombre} aria-pressed={openSub === sub.nombre} onclick={() => (openSub = openSub === sub.nombre ? null : sub.nombre)}>
													<span translate={sub.nombre === 'Otros' ? undefined : 'no'}>{sub.nombre}</span><span class="mono">{eur(sub.total)}</span>
												</button>
											{/each}
										</div>
									{/if}
									<p class="tiny muted big-t">Los más grandes{openSub ? ` de ${openSub}` : ''}</p>
									<ul class="movs compact">
										{#each big.slice(0, SHOW_BIG) as m (m.id)}
											<li>
												<span class="d mono tiny">{fmtDay(m.fecha)}</span>
												<span class="what"><span class="asunto" translate="no">{m.asunto}</span>{#if m.subcategoria && !openSub}<span class="tiny muted" translate="no">{m.subcategoria}</span>{/if}</span>
												<span class="mono amt">{eur(m.cantidad)}</span>
											</li>
										{/each}
									</ul>
									{#if big.length > SHOW_BIG}<p class="tiny muted">y {big.length - SHOW_BIG} más</p>{/if}
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<!-- Últimos meses: gastos e ingresos -->
		<section class="card s6" aria-label="Últimos meses">
			<div class="card-head">
				<h2 class="card-title">Por mes</h2>
				<div class="legend" aria-hidden="true">
					<span><i class="sw2 out"></i>Gastos</span>
					<span><i class="sw2 in"></i>Ingresos</span>
				</div>
			</div>
			<div class="bars" role="img" aria-label="Gastos e ingresos de los últimos {g.tendencia.length} meses">
				{#each g.tendencia as t, i}
					<a
						class="col"
						class:sel={t.mes === g.mes}
						class:hov={barHover === i}
						href={href(t.mes)}
						onpointerenter={() => (barHover = i)}
						onpointerleave={() => (barHover = null)}
						onfocus={() => (barHover = i)}
						onblur={() => (barHover = null)}
						aria-label="{monthLabel(t.mes)}: {eur(t.gastos)} gastados, {eur(t.ingresos)} de ingresos"
					>
						<span class="pair">
							<span class="b out" style="height: {t.gastos ? Math.max(2, (t.gastos / trendMax) * 100) : 0}%"></span>
							<span class="b in" style="height: {t.ingresos ? Math.max(2, (t.ingresos / trendMax) * 100) : 0}%"></span>
						</span>
						<span class="m">{monthLabel(t.mes, true)}</span>
					</a>
				{/each}
			</div>
			<p class="tiny muted bar-info">
				{#if barHover !== null}
					{@const t = g.tendencia[barHover]}
					<strong>{monthLabel(t.mes)}</strong>: {eur(t.gastos)} gastados · {eur(t.ingresos)} de ingresos · {t.ingresos - t.gastos >= 0 ? 'ahorro' : 'déficit'} de {eur(Math.abs(t.ingresos - t.gastos))}
				{:else}
					Media: {eur(g.tendencia.reduce((s, t) => s + t.gastos, 0) / g.tendencia.length)} de gasto y {eur(g.tendencia.reduce((s, t) => s + t.ingresos, 0) / g.tendencia.length)} de ingresos al mes · toca un mes para verlo
				{/if}
			</p>
		</section>

		<!-- Presupuestos -->
		<section class="card s4" aria-label="Presupuestos">
			<div class="card-head"><h2 class="card-title">Presupuestos</h2></div>
			{#if !g.esActual}
				<p class="muted small">Tu web solo da los presupuestos del mes en curso.</p>
			{:else if !g.presupuestos.length}
				<p class="muted small">No tienes presupuestos este mes.</p>
			{:else}
				{#if g.excluyendo}<p class="tiny muted">Con todas las cuentas: los calcula tu web y no se pueden separar.</p>{/if}
				<ul class="budgets">
					{#each g.presupuestos as p}
						<li>
							<div class="row">
								<span class="name">{p.etiqueta}</span>
								<span class="mono small">{eur0(p.gastado)} <span class="muted">/ {eur0(p.limite)}</span></span>
							</div>
							<div class="meter" role="meter" aria-valuenow={p.pct} aria-valuemin="0" aria-valuemax="100" aria-label={p.etiqueta}>
								<div class:over={p.excedido} class:near={!p.excedido && p.pct >= 80} style="width: {Math.min(100, p.pct)}%"></div>
							</div>
							<span class="tiny" class:bad={p.excedido}>
								{#if p.excedido}<Icon name="warning" size={12} /> Te has pasado {eur(-p.restante)}{:else}Quedan {eur(p.restante)} · {p.pct}%{/if}
							</span>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<section class="card s4" aria-label="Próximos cargos">
				<div class="card-head">
					<h2 class="card-title">Próximos cargos</h2>
					{#if g.recurrentesAlMes}<span class="tiny muted">{eur0(g.recurrentesAlMes)}/mes fijos</span>{/if}
				</div>
				{#if !g.recurrentes.length}
					<p class="muted small">No tienes movimientos recurrentes.</p>
				{:else}
					<ul class="movs compact">
						{#each g.recurrentes.slice(0, 8) as r}
							<li>
								<span class="d mono tiny">{r.proxima ? fmtDay(r.proxima) : ''}</span>
								<span class="what"><span class="asunto" translate="no">{r.asunto}</span><span class="tiny muted">{FREQ[r.frecuencia] ?? r.frecuencia}</span></span>
								<span class="mono amt" class:in={r.ingreso}>{r.ingreso && !ui.hideMoney ? '+' : ''}{eur(r.cantidad)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>

		<div class="s4 stack">
			<section class="card" aria-label="Cuentas">
				<div class="card-head">
					<h2 class="card-title">Cuentas</h2>
					<span class="mono small">{eur(g.saldoTotal)}</span>
				</div>
				<ul class="movs compact">
					{#each g.cuentas as c}
						<li>
							<span class="what"><span class="asunto" translate="no">{c.nombre}</span><span class="tiny muted">{c.tipo.toLowerCase()}{c.digitos ? ` · ···${c.digitos}` : ''}</span></span>
							<span class="mono amt" class:neg={c.saldo < 0}>{eur(c.saldo)}</span>
						</li>
					{/each}
				</ul>
			</section>

			{#if g.metas.length}
				<section class="card" aria-label="Metas de ahorro">
					<div class="card-head"><h2 class="card-title">Metas de ahorro</h2></div>
					<ul class="budgets">
						{#each g.metas as m}
							<li>
								<div class="row">
									<span class="name" translate="no">{m.nombre}</span>
									<span class="mono small">{eur0(m.ahorrado)} <span class="muted">/ {eur0(m.objetivo)}</span></span>
								</div>
								<div class="meter" role="meter" aria-valuenow={m.pct} aria-valuemin="0" aria-valuemax="100" aria-label={m.nombre}>
									<div class="goal" style="width: {Math.min(100, m.pct)}%"></div>
								</div>
								<span class="tiny muted">{m.completado ? 'Conseguida' : `${m.pct}%`}{m.fechaLimite ? ` · para el ${fmtDay(m.fechaLimite)}` : ''}</span>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</div>
	</div>
{/if}

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		flex-wrap: wrap;
		margin-bottom: 20px;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.months {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.months .cur {
		min-width: 150px;
		text-align: center;
		font-weight: 600;
	}
	.eye {
		margin-left: 6px;
	}
	.acc {
		margin-left: 6px;
		gap: 6px;
		white-space: nowrap;
	}
	.acc.on {
		background: var(--pop-bg);
		color: var(--pop-text);
	}
	.eye[aria-pressed='true'] {
		background: var(--pop-bg);
		color: var(--pop-text);
	}
	.disabled {
		opacity: 0.35;
		pointer-events: none;
	}
	.warn {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 12px 16px;
		border-radius: var(--radius-md);
		background: var(--danger-bg);
		color: var(--danger-ink);
		font-size: 14px;
		margin-bottom: 20px;
	}
	.g {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		gap: 20px;
		align-items: start;
	}
	.s4 {
		grid-column: span 4;
	}
	.s6 {
		grid-column: span 6;
	}
	.s8 {
		grid-column: span 8;
	}
	.stack {
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.lbl {
		font-size: 13px;
		color: var(--muted);
	}

	/* Resumen */
	.nums {
		display: flex;
		justify-content: space-between;
		gap: 20px;
		flex-wrap: wrap;
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.huge {
		font-size: 56px;
		line-height: 1;
	}
	.cmp {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.cmp.down :global(svg) {
		transform: rotate(180deg);
	}
	.cmp.up {
		color: var(--danger-ink);
	}
	.cmp.down {
		color: var(--ok);
	}
	.cmp:not(.up):not(.down) :global(svg) {
		display: none;
	}
	.side-nums {
		display: grid;
		grid-template-columns: repeat(3, auto);
		gap: 6px 22px;
		align-content: start;
	}
	.side-nums div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.v {
		font-size: 16px;
		font-weight: 600;
	}
	.neg {
		color: var(--danger-ink);
	}
	.legend {
		display: flex;
		gap: 16px;
		font-size: 12px;
		color: var(--muted);
		margin: 18px 0 4px;
	}
	.card-head .legend {
		margin: 0;
	}
	.legend span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.sw {
		display: inline-block;
		width: 16px;
		height: 0;
		border-top: 2px solid var(--ink);
	}
	.sw.prev {
		border-top: 2px dashed var(--muted-2);
	}
	.chart {
		position: relative;
		width: 100%;
	}
	svg {
		display: block;
		touch-action: pan-y;
	}
	.grid {
		stroke: var(--line-soft);
	}
	.base {
		stroke: var(--line);
	}
	.axis {
		fill: var(--muted-2);
		font-size: 11px;
		font-family: var(--font-mono);
	}
	.line {
		fill: none;
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.line.now {
		stroke: var(--ink);
	}
	.line.prev {
		stroke: var(--muted-2);
		stroke-dasharray: 5 5;
	}
	.dot {
		fill: var(--ink);
		stroke: var(--card);
		stroke-width: 2;
	}
	.dot.prev {
		fill: var(--muted-2);
	}
	.cross {
		stroke: var(--dash);
	}
	.tip {
		position: absolute;
		top: 0;
		transform: translateX(12px);
		background: var(--pop-bg);
		color: var(--pop-text);
		border-radius: var(--radius-sm);
		padding: 8px 10px;
		font-size: 12px;
		display: flex;
		flex-direction: column;
		gap: 3px;
		pointer-events: none;
		white-space: nowrap;
		box-shadow: var(--shadow-pop);
	}
	.tip.left {
		transform: translateX(calc(-100% - 12px));
	}
	.tip span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-family: var(--font-mono);
	}
	.tip .sw.now {
		border-top-color: var(--pop-text);
	}

	/* Presupuestos y metas */
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.budgets {
		display: flex;
		flex-direction: column;
		gap: 14px;
	}
	.budgets li {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.row {
		display: flex;
		justify-content: space-between;
		gap: 10px;
		align-items: baseline;
	}
	.name {
		font-weight: 600;
		font-size: 14px;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meter {
		height: 8px;
		border-radius: 99px;
		background: var(--chip);
		overflow: hidden;
	}
	.meter div {
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.meter div.near {
		background: var(--muted);
	}
	.meter div.over {
		background: var(--danger);
	}
	.bad {
		color: var(--danger-ink);
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	/* Categorías */
	.g {
		--cat-1: #2f3bd9;
		--cat-2: #e8892c;
		--cat-3: #0f7a63;
		--cat-4: #e47aa6;
		--cat-5: #8a6bd1;
		--cat-other: var(--dash);
		--in: #1f9d55;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) .g {
			--cat-1: #7b86ff;
			--cat-2: #f0a050;
			--cat-3: #1f9a7c;
			--cat-4: #f5a3c5;
			--cat-5: #a48ff0;
			--in: #3fbf75;
		}
	}
	:global(:root[data-theme='dark']) .g {
		--cat-1: #7b86ff;
		--cat-2: #f0a050;
		--cat-3: #1f9a7c;
		--cat-4: #f5a3c5;
		--cat-5: #a48ff0;
		--in: #3fbf75;
	}
	.split {
		display: flex;
		gap: 2px;
		height: 14px;
		margin: 2px 0 0;
	}
	.seg {
		min-width: 3px;
		transition: opacity 0.15s;
	}
	.seg:first-child {
		border-radius: 4px 0 0 4px;
	}
	.seg:last-child {
		border-radius: 0 4px 4px 0;
	}
	.seg:only-child {
		border-radius: 4px;
	}
	.seg.dim {
		opacity: 0.35;
	}
	.split-info {
		margin: 8px 0 6px;
		min-height: 1.4em;
	}
	.cat .name {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
		flex: none;
	}
	.open {
		padding: 6px 0 10px 12px;
		border-left: 2px solid var(--line);
		margin: 0 0 6px 2px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.big-t {
		margin: 4px 0 0;
	}
	.sub {
		display: inline-flex;
		gap: 8px;
		align-items: baseline;
		border: 1px solid var(--line);
		background: var(--card);
		color: var(--ink);
		border-radius: 99px;
		padding: 5px 11px;
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}
	.sub .mono {
		color: var(--muted);
		font-size: 12px;
	}
	.sub:hover {
		background: var(--card-2);
	}
	.sub.on {
		background: var(--pop-bg);
		color: var(--pop-text);
		border-color: var(--pop-bg);
	}
	.sub.on .mono {
		color: inherit;
		opacity: 0.75;
	}
	.cats {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.cat {
		width: 100%;
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 6px 12px;
		text-align: left;
		background: none;
		border: 0;
		padding: 8px 10px;
		margin: 0 -10px;
		width: calc(100% + 20px);
		border-radius: var(--radius-sm);
		color: var(--ink);
		cursor: pointer;
	}
	.cat:hover,
	.cat[aria-expanded='true'] {
		background: var(--card-2);
	}
	.cat .bar {
		grid-column: 1 / -1;
		height: 6px;
		border-radius: 99px;
		background: var(--chip);
		overflow: hidden;
	}
	.cat .bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--ink);
	}
	.cat .tiny {
		grid-column: 1 / -1;
	}
	.subs {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	/* Barras por mes */
	.bars {
		display: flex;
		align-items: stretch;
		gap: 6px;
		height: 170px;
	}
	.col {
		flex: 1;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		align-items: center;
		gap: 6px;
		text-decoration: none;
		color: var(--muted-2);
		min-width: 0;
		border-radius: var(--radius-sm);
	}
	.pair {
		flex: 1;
		width: 100%;
		max-width: 34px;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: 2px;
		opacity: 0.45;
		transition: opacity 0.15s;
	}
	.col.sel .pair,
	.col.hov .pair,
	.col:focus-visible .pair {
		opacity: 1;
	}
	.col .b {
		flex: 1;
		border-radius: 4px 4px 0 0;
	}
	.b.out {
		background: var(--ink);
	}
	.b.in {
		background: var(--in);
	}
	.sw2 {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 3px;
		margin-right: 6px;
		vertical-align: -1px;
	}
	.sw2.out {
		background: var(--ink);
	}
	.sw2.in {
		background: var(--in);
	}
	.col .m {
		font-size: 11px;
		font-family: var(--font-mono);
	}
	.col.sel .m {
		color: var(--ink);
		font-weight: 600;
	}
	.bar-info {
		margin: 10px 0 0;
		min-height: 1.4em;
	}

	/* Listas de movimientos */
	.movs li {
		display: grid;
		grid-template-columns: 56px 1fr auto;
		gap: 12px;
		align-items: center;
		padding: 10px 0;
		border-top: 1px solid var(--line-soft);
	}
	.movs li:first-child {
		border-top: 0;
	}
	.movs.compact li {
		padding: 8px 0;
	}
	.d {
		color: var(--muted);
	}
	.what {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-width: 0;
	}
	.asunto {
		font-size: 14px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.what .tiny {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.amt {
		font-size: 14px;
		font-weight: 600;
	}
	.amt.in {
		color: var(--ok);
	}
	.stack .movs li:not(:has(.d)) {
		grid-template-columns: 1fr auto;
	}
	.hero,
	.recent {
		align-self: stretch;
	}
	.recent .movs.scroll {
		max-height: 520px;
		overflow-y: auto;
		margin-right: -8px;
		padding-right: 8px;
	}
	.more {
		margin-top: 8px;
		width: 100%;
	}

	@media (max-width: 1100px) {
		.s4,
		.s6,
		.s8 {
			grid-column: span 12;
		}
		.stack {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
		}
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.g,
		.stack {
			gap: 14px;
		}
		.huge {
			font-size: 44px;
		}
		.side-nums {
			grid-template-columns: repeat(3, 1fr);
			width: 100%;
		}
		.months {
			flex-wrap: wrap;
			gap: 8px;
		}
		.months .cur {
			min-width: 0;
			white-space: nowrap;
		}
		.acc,
		.eye {
			margin-left: 0;
		}
		.g :global(.card) {
			padding: 20px;
			border-radius: 26px;
		}
		.bars {
			height: 140px;
			gap: 3px;
		}
		.col .m {
			font-size: 10px;
		}
	}
</style>
