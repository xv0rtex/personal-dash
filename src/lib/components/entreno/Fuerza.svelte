<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// La fuerza en Entreno: resumen, semanas, músculos, progreso y los últimos entrenos, todo de openGym
	import type { trainingPage } from '#lib/server/training.ts';
	import type { Progress } from '#lib/server/gym-rules.ts';
	import { formatDuration, shortDate } from '#lib/time.ts';

	let { train }: { train: ReturnType<typeof trainingPage> } = $props();
	const s = $derived(train.stats);

	const whole = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0, useGrouping: 'always' });
	const one = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
	const signed = (v: number, text: string) => (v === 0 ? 'igual' : `${v > 0 ? '+' : '−'}${text}`);

	const tiles = $derived.by(() => {
		if (!s) return [];
		const [r, b] = [s.recent, s.before];
		const kg = (v: number) => `${whole.format(v)} kg`;
		return [
			{ label: 'Entrenos', value: String(r.workouts), diff: b && signed(r.workouts - b.workouts, String(Math.abs(r.workouts - b.workouts))) },
			{ label: 'Kilos movidos', value: whole.format(r.kg), diff: b && signed(r.kg - b.kg, kg(Math.abs(r.kg - b.kg))) },
			{ label: 'Series', value: whole.format(r.sets), diff: b && signed(r.sets - b.sets, String(Math.abs(r.sets - b.sets))) },
			{ label: 'Tiempo', value: r.minutes ? formatDuration(r.minutes) : '–', diff: b && signed(r.minutes - b.minutes, formatDuration(Math.abs(r.minutes - b.minutes))) }
		];
	});

	// ---- Por semanas
	type Metric = 'kg' | 'sets' | 'minutes';
	const METRICS: [Metric, string][] = [['kg', 'Kilos'], ['sets', 'Series'], ['minutes', 'Tiempo']];
	let metric = $state<Metric>('kg');
	const show = (v: number) => (metric === 'kg' ? `${whole.format(v)} kg` : metric === 'sets' ? `${v} ${v === 1 ? 'serie' : 'series'}` : formatDuration(v));
	const top = $derived(s ? Math.max(1, ...s.weeks.map((w) => w[metric])) : 1);
	const weekTip = (w: NonNullable<typeof s>['weeks'][number]) => `Semana del ${shortDate(w.monday)}: ${w.workouts ? `${show(w[metric])} en ${w.workouts} ${w.workouts === 1 ? 'entreno' : 'entrenos'}` : 'sin entrenos'}`;
	const most = $derived(s ? Math.max(1, ...s.muscles.map((m) => m.sets)) : 1);

	// ---- Progreso
	const W = 120;
	const H = 34;
	function line(p: Progress) {
		const v = p.points.map((x) => x.value);
		const [lo, hi] = [Math.min(...v), Math.max(...v)];
		const t = p.points.map((x) => Date.parse(x.date));
		const x = (i: number) => 5 + ((t[i] - t[0]) / (t[t.length - 1] - t[0] || 1)) * (W - 10);
		const y = (n: number) => (hi === lo ? H / 2 : H - 5 - ((n - lo) / (hi - lo)) * (H - 10));
		return { path: v.map((n, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join(''), x: x(v.length - 1), y: y(v[v.length - 1]) };
	}
	const unit = (p: Progress) => (p.kind === 'rm' || p.kind === 'kg' ? p.unit : p.kind === 'reps' ? 'rep.' : 's');
	const best = (p: Progress) => (p.kind === 'rm' || p.kind === 'kg' ? `${one.format(p.best.weight ?? 0)} ${p.unit} × ${p.best.reps}` : p.kind === 'reps' ? `${p.best.reps} rep.` : `${p.best.seconds} s`);
	const story = (p: Progress) => `${p.kind === 'rm' ? '1RM estimado' : p.kind === 'kg' ? 'Más peso' : 'Mejor serie'}: ${one.format(p.points[0].value)} ${unit(p)} el ${shortDate(p.points[0].date)}, ${one.format(p.points[p.points.length - 1].value)} ${unit(p)} el ${shortDate(p.points[p.points.length - 1].date)}`;

	let all = $state(false);
</script>

{#if s}
	<section class="card" aria-labelledby="f-t">
		<div class="card-head">
			<div>
				<h2 class="card-title" id="f-t">Fuerza</h2>
				<span class="small muted">Últimas 4 semanas{s.before ? ', frente a las 4 de antes' : ''}</span>
			</div>
			{#if train.gym?.weekly}<span class="small muted">{train.gym.weekDone} de {train.gym.weekly} esta semana{train.gym.streak ? ` · ${train.gym.streak} ${train.gym.streak === 1 ? 'semana seguida' : 'semanas seguidas'}` : ''}</span>{/if}
		</div>
		<dl class="tiles">
			{#each tiles as t (t.label)}
				<div>
					<dt class="small muted">{t.label}</dt>
					<dd>{t.value}</dd>
					{#if t.diff}<dd class="d small muted">{t.diff}</dd>{/if}
				</div>
			{/each}
		</dl>

		<div class="charts">
			<div class="ch">
				<div class="ct">
					<h3>Por semana</h3>
					<div class="seg" role="group" aria-label="Qué se mide">
						{#each METRICS as [k, t] (k)}<button aria-pressed={metric === k} onclick={() => (metric = k)}>{t}</button>{/each}
					</div>
				</div>
				<div class="plot">
					<span class="max small muted">{show(top)}</span>
					<div class="cols">
						{#each s.weeks as w, i (w.monday)}
							<button class="col" class:now={i === s.weeks.length - 1} class:tip-start={i < 3} class:tip-end={i > s.weeks.length - 5} data-tip={weekTip(w)} aria-label={weekTip(w)}>
								<span style="height: {(w[metric] / top) * 100}%"></span>
							</button>
						{/each}
					</div>
					<div class="x small muted">
						{#each s.weeks as w, i (w.monday)}<span>{i % 4 === 0 ? shortDate(w.monday).split(', ').pop() : i === s.weeks.length - 1 ? 'Esta' : ''}</span>{/each}
					</div>
				</div>
			</div>
			<div class="ch">
				<div class="ct"><h3>Series por músculo</h3><span class="small muted">4 semanas</span></div>
				<ul class="mus">
					{#each s.muscles as m (m.group)}
						<li><span>{m.group}</span><i><b style="width: {(m.sets / most) * 100}%"></b></i><span class="n">{m.sets}</span></li>
					{/each}
				</ul>
			</div>
		</div>

		{#if s.progress.length}
			<div class="ct pt"><h3>Progreso por ejercicio</h3><span class="small muted">12 semanas. Con peso, lo que levantarías una sola vez, estimado de tu mejor serie</span></div>
			<ul class="prog">
				{#each s.progress as p (p.id)}
					{@const l = line(p)}
					<li>
						<span class="who"><span class="e-n" translate="no">{p.name}</span><span class="small muted">{best(p)}</span></span>
						<span class="sp" data-tip={story(p)} role="img" aria-label={story(p)}>
							<svg viewBox="0 0 {W} {H}" width={W} height={H} aria-hidden="true"><path d={l.path} /><circle cx={l.x} cy={l.y} r="4" /></svg>
						</span>
						<span class="num"><b>{one.format(p.points[p.points.length - 1].value)} {unit(p)}</b><span class="small muted">{signed(p.change, one.format(Math.abs(p.change)))}</span></span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/if}

<section class="card">
	<div class="card-head">
		<h2 class="card-title">{s ? 'Últimos entrenos' : 'Fuerza'}</h2>
		{#if s}<span class="small muted">{s.total} {s.total === 1 ? 'guardado' : 'guardados'}{s.first ? ` desde el ${shortDate(s.first)}` : ''}</span>{/if}
	</div>
	{#if train.workouts.length}
		<div class="wks">
			{#each all ? train.workouts : train.workouts.slice(0, 4) as w (w.id)}
				<article>
					<header><strong translate="no">{w.name}</strong><span class="small muted">{shortDate(w.date)}</span></header>
					<p class="small muted">{[w.minutes ? formatDuration(w.minutes) : '', `${w.sets} ${w.sets === 1 ? 'serie' : 'series'}`, w.kg ? `${whole.format(w.kg)} kg` : ''].filter(Boolean).join(' · ')}</p>
					<ul>
						{#each w.exercises as e}
							<li>
								<span class="e-n" translate="no">{e.name}</span>
								<span class="small muted">{e.sets}{#if e.record}{' · '}<b class="up">récord</b>{:else if e.change}{' · '}<b class:up={e.change.up}>{e.change.text}</b>{/if}</span>
							</li>
						{/each}
					</ul>
				</article>
			{/each}
		</div>
		{#if train.workouts.length > 4}<button class="btn btn-sm btn-soft more" onclick={() => (all = !all)}>{all ? 'Ver menos' : 'Ver más'}</button>{/if}
	{:else}
		<p class="muted small empty">{#if train.gym?.source === 'opengym'}Aquí saldrá cada entreno que termines en openGym, con sus series, sus pesos y las estadísticas.{:else}Conecta openGym en <a href="/ajustes/habitos">Ajustes › Hábitos</a> y aquí saldrán tus entrenos con sus series y sus pesos.{/if}</p>
	{/if}
	{#if !train.history && train.gym?.source === 'opengym'}<p class="muted small hint">Llega cada entreno desde que conectaste el aviso. Para traer también los de antes, crea un token en openGym (Ajustes › Integraciones › Tokens de API) y ponlo en el <code>.env</code> como <code>OPENGYM_TOKEN</code>, con la dirección en <code>OPENGYM_URL</code>.</p>{/if}
</section>

<style>
	h3 {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px 24px;
		margin: 4px 0 0;
	}
	.tiles dd {
		margin: 0;
		font-size: 30px;
		font-weight: 600;
		letter-spacing: -0.02em;
		line-height: 1.2;
	}
	.tiles dd.d {
		font-size: 13px;
		font-weight: 400;
		letter-spacing: 0;
	}
	.charts {
		display: grid;
		grid-template-columns: 1.5fr 1fr;
		gap: 32px 48px;
		margin-top: 28px;
	}
	.ch {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.ct {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 4px 16px;
		min-height: 40px;
	}
	.plot {
		position: relative;
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.max {
		padding-bottom: 3px;
		font-size: 11.5px;
	}
	.cols {
		flex: 1;
		min-height: 150px;
		border-top: 1px solid var(--line-soft);
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		border-bottom: 1px solid var(--line);
	}
	.col {
		position: relative;
		border: 0;
		padding: 0;
		background: transparent;
		border-radius: 6px 6px 0 0;
	}
	.col span {
		position: absolute;
		bottom: 0;
		left: 1px;
		right: 1px;
		max-width: 24px;
		margin: 0 auto;
		border-radius: 4px 4px 0 0;
		background: var(--heat-2);
	}
	.col.now span {
		background: var(--ink);
	}
	.col:hover,
	.col:focus-visible {
		background: var(--chip);
	}
	.x {
		display: grid;
		grid-template-columns: repeat(12, minmax(0, 1fr));
		padding-top: 6px;
		font-size: 11.5px;
	}
	.x span {
		display: flex;
		justify-content: center;
		white-space: nowrap;
		width: 0;
		min-width: 100%;
	}
	.mus,
	.prog,
	.wks ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.mus {
		display: grid;
		gap: 10px;
		font-size: 13.5px;
	}
	.mus li {
		display: grid;
		grid-template-columns: 64px 1fr 32px;
		align-items: center;
		gap: 10px;
	}
	.mus i {
		height: 12px;
	}
	.mus i b {
		display: block;
		height: 100%;
		border-radius: 0 4px 4px 0;
		background: var(--ink);
	}
	.n {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
	.pt {
		margin-top: 28px;
	}
	.prog {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0 48px;
	}
	.prog li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 120px 84px;
		align-items: center;
		gap: 16px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line-soft);
	}
	.who,
	.num {
		display: grid;
		gap: 1px;
	}
	.num {
		text-align: right;
		font-size: 14px;
	}
	.num b {
		font-weight: 600;
	}
	.sp {
		line-height: 0;
	}
	svg {
		overflow: visible;
	}
	path {
		fill: none;
		stroke: var(--heat-2);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	circle {
		fill: var(--ink);
		stroke: var(--card);
		stroke-width: 2;
	}
	.e-n {
		display: block;
		font-size: 14px;
	}
	.e-n::first-letter {
		text-transform: uppercase;
	}
	.wks {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(250px, 100%), 1fr));
		gap: 24px 32px;
	}
	.wks header {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 12px;
	}
	.wks header span {
		white-space: nowrap;
	}
	.wks p {
		margin: 2px 0 0;
		padding-bottom: 8px;
		border-bottom: 1px solid var(--line);
	}
	.wks li {
		display: grid;
		gap: 1px;
		padding: 8px 0;
	}
	.wks li b {
		font-weight: 600;
	}
	.wks li b.up {
		color: var(--ink);
	}
	.more {
		margin-top: 12px;
	}
	.empty {
		margin: 0;
	}
	.hint {
		margin: 16px 0 0;
		max-width: 76ch;
		line-height: 1.5;
	}
	@media (max-width: 899px) {
		.tiles {
			grid-template-columns: 1fr 1fr;
		}
		.tiles dd {
			font-size: 26px;
		}
		.charts,
		.prog {
			grid-template-columns: minmax(0, 1fr);
		}
		.prog li {
			grid-template-columns: minmax(0, 1fr) 72px 76px;
			gap: 12px;
		}
		.sp svg {
			width: 72px;
		}
	}
</style>
