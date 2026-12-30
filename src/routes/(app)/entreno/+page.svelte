<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import Fuerza from '#lib/components/entreno/Fuerza.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, weekdayOf, DAY_LETTER, DAY_SHORT, DAY_NAMES, daysBetween, formatDuration, longDate, shortDate } from '#lib/time.ts';
	import type { Feel, Level } from '#lib/server/run-rules.ts';

	let { data } = $props();
	const p = $derived(data.train.run);
	const today = $derived(data.train.days.find((d) => d.today)!);

	const one = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
	const two = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
	const FEEL: Record<Feel, string> = { facil: 'Fácil', bien: 'Bien', dura: 'Dura', molestias: 'Con molestias' };
	const full = (iso: string) => `${longDate(iso)}${iso.slice(0, 4) === data.today.slice(0, 4) ? '' : ` de ${iso.slice(0, 4)}`}`;

	let busy = $state(false);
	async function send(call: () => Promise<unknown>, done?: string) {
		busy = true;
		try {
			await call();
			await invalidateAll();
			if (done) ui.toast(done);
			return true;
		} catch (e) {
			ui.error(e);
			return false;
		} finally {
			busy = false;
		}
	}

	// ---- El plan
	let editing = $state(false);
	const fresh = () => ({
		start: p?.cfg.start ?? data.firstDay,
		level: (p?.cfg.level ?? 'cero') as Level,
		days: [...(p?.cfg.days ?? [1, 3, 5])] as number[],
		long: p?.cfg.long ?? 5,
		race: p?.cfg.race ?? '',
		raceName: p?.cfg.raceName ?? ''
	});
	let form = $state(untrack(fresh));
	// Si no empieza en lunes, esa semana es de prueba y el plan cuenta desde la siguiente
	const ready = $derived(form.start ? addDays(form.start, ((7 - weekdayOf(form.start)) % 7) + (data.needs[form.level] - 1) * 7 + 6) : '');
	const tooSoon = $derived(!!form.race && !!ready && form.race < addDays(ready, -6));
	const close = $derived([...form.days].sort((a, b) => a - b).some((d, i, l) => (l[(i + 1) % l.length] - d + 7) % 7 === 1));
	function pickDay(i: number) {
		if (form.days.includes(i)) form.days = form.days.filter((d) => d !== i);
		else form.days = [...form.days, i].slice(-3);
		if (!form.days.includes(form.long) && form.days.length) form.long = Math.max(...form.days);
	}
	async function savePlan(e: SubmitEvent) {
		e.preventDefault();
		if (await send(() => api('/api/running', { method: 'PUT', body: form }), 'Plan guardado')) {
			editing = false;
			picked = null;
		}
	}
	let sure = $state(false);
	async function remove() {
		if (!sure) return void (sure = true);
		sure = false;
		if (await op('quitar')) editing = false;
	}
	const op = (name: string) => send(async () => ui.toast((await api<{ text: string }>('/api/running', { method: 'PATCH', body: { op: name } })).text));

	// ---- Las rutinas del gym
	let routines = $state<string[] | null>(null);
	const openRoutines = () => (routines = routines ? null : [...(data.train.plan ?? Array(7).fill(''))]);
	async function saveRoutines(e: SubmitEvent) {
		e.preventDefault();
		if (await send(() => api('/api/gym/week', { method: 'PUT', body: { week: routines } }), 'Rutinas guardadas')) routines = null;
	}

	// ---- Apuntar una carrera
	let log = $state<{ date: string; km: number | null; minutes: number | null; feel: Feel | null } | null>(null);
	const openLog = (date = data.today) => {
		const r = p?.runs.find((x) => x.date === date);
		log = { date, km: r?.km ?? null, minutes: r?.minutes ?? null, feel: r?.feel ?? null };
	};
	async function saveLog(e: SubmitEvent) {
		e.preventDefault();
		if (await send(() => api('/api/running', { body: log }), 'Apuntada')) log = null;
	}
	async function dropLog() {
		if (await send(() => api('/api/running', { method: 'DELETE', body: { date: log!.date } }), 'Borrada')) log = null;
	}
	const focus = (el: HTMLElement) => el.focus();
	const copy = () => navigator.clipboard.writeText(data.hook ?? '').then(() => ui.toast('Copiada'), () => ui.toast('No he podido copiarla', 'error'));

	// ---- La semana que se está mirando
	let picked = $state<number | null>(null);
	const at = $derived(p ? Math.min(picked ?? p.current, p.weeks.length - 1) : 0);
	const week = $derived(p?.weeks[at]);
	const top = $derived(p ? Math.max(...p.weeks.map((w) => Math.max(w.km, w.doneKm))) : 1);
	const weekTip = (w: NonNullable<typeof p>['weeks'][number]) => `Semana ${w.n} · ${w.extra === 'pausa' ? 'en pausa' : `${one.format(w.km)} km`}${w.doneKm ? ` · hechos ${one.format(w.doneKm)}` : ''}${w.goal && !w.extra ? ` · ${w.goal}` : ''}`;
	const EXTRA = { probar: 'Primera toma de contacto. El plan cuenta desde el lunes', repetir: 'Se repite', mantener: 'Mantener: sobra tiempo hasta la carrera', pausa: 'En pausa: no cuenta como fallo' };
	const heroWhen = $derived(!p?.next ? '' : p.next.days === 0 ? 'Hoy toca' : p.next.late ? 'Te queda de esta semana' : p.next.days === 1 ? 'Mañana' : longDate(p.next.date));
</script>

<svelte:head><title>Entreno · dash.</title></svelte:head>
<svelte:window onkeydown={(e) => e.key === 'Escape' && (log = null)} />

<div class="head">
	<div>
		<h1 class="serif">Entreno</h1>
		{#if p?.finish}
			<span class="muted">{#if p.cfg.race}{#if p.cfg.raceName}<span translate="no">{p.cfg.raceName}</span>{:else}<span>Media maratón</span>{/if}, <span>{full(p.cfg.race)}</span>{:else}Media maratón, sin carrera elegida. Llegarías el {full(p.finish)}{/if}</span>
		{:else}
			<span class="muted">El gym y correr, en la misma semana.</span>
		{/if}
	</div>
	<div class="acts">
		{#if data.flags.claude}<button class="btn" onclick={() => ui.ask('¿Cómo voy con el entreno y qué me toca ahora?')}><Icon name="sparkle" size={16} />Preguntar a TARS</button>{/if}
		{#if data.train.gym}<button class="btn" onclick={openRoutines}><Icon name="list" size={16} />Rutinas</button>{/if}
		{#if p}<button class="btn" onclick={() => ((form = fresh()), (sure = false), (editing = !editing))}><Icon name={editing ? 'close' : 'sliders'} size={16} />{editing ? 'Cerrar' : 'Ajustar plan'}</button>{/if}
	</div>
</div>

<section class="card strip" aria-label="La semana">
	{#each data.train.days as d (d.date)}
		<div class:now={d.today} class:gone={d.past}>
			<span class="d-n">{DAY_SHORT[weekdayOf(d.date)]} <b>{Number(d.date.slice(8))}</b></span>
			{#if d.run}<span class="it" class:done={d.run.done}>{#if d.run.done}<Icon name="check" size={12} stroke={2.8} />{/if}<b>Correr</b><small>{d.run.title}</small></span>{/if}
			{#if d.gym}<span class="it" class:done={d.gym.state === 'done'} class:soft={d.gym.state === 'optional' || d.gym.state === 'missed'}>{#if d.gym.state === 'done'}<Icon name="check" size={12} stroke={2.8} />{/if}<b>Gym</b>{#if d.gym.routine}<small class="rt-n" translate="no">{d.gym.routine}</small>{/if}<small>{d.gym.state === 'optional' ? 'opcional' : d.gym.state === 'missed' ? 'no consta' : (d.gym.start ?? '')}</small></span>{/if}
			{#if !d.run && !d.gym}<span class="rest">Descanso</span>{/if}
		</div>
	{/each}
</section>

{#if data.train.legs}<section class="card advice"><p>{data.train.legs}</p></section>{/if}

{#if data.train.creatine}
	{@const c = data.train.creatine}
	<section class="card crea" aria-label="Creatina">
		<button class="tick" class:on={c.done} aria-pressed={c.done} disabled={busy} onclick={() => send(() => api(`/api/habits/${c.id}/toggle`, { body: {} }))} aria-label={c.done ? 'Desmarcar la creatina de hoy' : 'Marcar la creatina de hoy'}>{#if c.done}<Icon name="check" size={18} stroke={2.6} />{/if}</button>
		<span class="c-t"><strong>Creatina</strong><span class="small muted">{c.done ? 'Tomada hoy' : 'Hoy, sin tomar'}{c.streak > 1 ? ` · ${c.streak} días seguidos` : ''} · {c.month} de los últimos 30 días</span></span>
		<span class="c-w">
			{#each c.week as d (d.date)}<i class:on={d.done} role="img" aria-label="{longDate(d.date)}: {d.done ? 'tomada' : 'sin tomar'}" data-tip="{shortDate(d.date)}: {d.done ? 'tomada' : 'sin tomar'}">{DAY_LETTER[weekdayOf(d.date)]}</i>{/each}
		</span>
	</section>
{/if}

{#if data.train.gym && (routines || !data.train.plan || data.train.diff.length)}
	<section class="card rout">
		{#if routines}
			<form onsubmit={saveRoutines}>
				<div class="card-head">
					<div><h2 class="card-title">Qué rutina toca cada día</h2><span class="small muted">Con el mismo nombre que en openGym. Vacío, sin gym. Los días de correr se cambian en «Ajustar plan».</span></div>
				</div>
				<div class="r-in">
					{#each DAY_NAMES as n, i}
						<label><span class="small muted">{n}{p?.cfg.days.includes(i) ? (p.cfg.long === i ? ' · tirada larga' : ' · correr') : ''}</span><input class="input" bind:value={routines[i]} maxlength="60" list="r-list" /></label>
					{/each}
				</div>
				<datalist id="r-list">{#each data.train.routines as r}<option value={r}></option>{/each}</datalist>
				<div class="row"><button type="button" class="btn btn-ghost" onclick={() => (routines = null)}>Cancelar</button><button class="btn btn-dark" disabled={busy}>Guardar</button></div>
			</form>
		{:else if data.train.plan}
			<p><strong>Tu plan semanal de openGym va por otro lado.</strong> Cámbialo allí, en Plan › Plan semanal:</p>
			<ul>
				{#each data.train.diff as d (d.day)}<li><b>{DAY_NAMES[d.day]}</b>: {d.mine ? `pon «${d.mine}»` : 'déjalo en descanso'}{d.theirs ? ` (ahora, «${d.theirs}»)` : ''}</li>{/each}
			</ul>
		{:else}
			<div class="none"><p class="muted">Di qué rutina toca cada día y saldrá aquí, en Hoy y en los avisos.</p><button class="btn btn-sm btn-soft" onclick={openRoutines}>Poner rutinas</button></div>
		{/if}
	</section>
{/if}

{#if !p || editing}
	<form class="card setup" onsubmit={savePlan}>
		<div class="wide">
			<h2 class="card-title">{p ? 'Ajustar el plan' : 'Tu plan para la media maratón'}</h2>
			{#if !p}<p class="muted">Tres salidas por semana, empezando por correr un minuto y andar dos. Se guía por el esfuerzo, no por el ritmo. Podrás repetir semanas y pausarlo.</p>{/if}
		</div>
		<div class="field">
			<span class="label">Desde dónde empiezas</span>
			<div class="seg lv" role="group" aria-label="Desde dónde empiezas">
				<button type="button" aria-pressed={form.level === 'cero'} onclick={() => (form.level = 'cero')}>Poco o nada</button>
				<button type="button" aria-pressed={form.level === '5k'} onclick={() => (form.level = '5k')}>Ya corro 5 km</button>
				<button type="button" aria-pressed={form.level === '10k'} onclick={() => (form.level = '10k')}>Ya corro 10 km</button>
			</div>
		</div>
		<div class="field">
			<label for="r-start">Primera salida</label>
			<DateField id="r-start" bind:value={form.start} required />
			{#if form.start && weekdayOf(form.start) !== 0}<span class="tiny muted">Esa semana es de prueba. El plan cuenta desde el lunes siguiente.</span>{/if}
		</div>
		<div class="field">
			<span class="label">Tres días para correr</span>
			<div class="days">
				{#each DAY_LETTER as l, i}
					<button type="button" aria-pressed={form.days.includes(i)} aria-label={DAY_NAMES[i]} onclick={() => pickDay(i)}>{l}</button>
				{/each}
			</div>
			{#if close}<span class="tiny muted">Hay dos seguidos. Mejor deja un día en medio.</span>{/if}
		</div>
		<div class="field">
			<span class="label">El de la salida larga</span>
			<div class="seg lv" role="group" aria-label="El de la salida larga">
				{#each [...form.days].sort((a, b) => a - b) as d (d)}
					<button type="button" aria-pressed={form.long === d} onclick={() => (form.long = d)}>{DAY_NAMES[d]}</button>
				{/each}
			</div>
		</div>
		<div class="field">
			<label for="r-race">Día de la carrera (si ya la sabes)</label>
			<DateField id="r-race" bind:value={form.race} />
		</div>
		<div class="field">
			<label for="r-name">Qué carrera</label>
			<input id="r-name" class="input" bind:value={form.raceName} maxlength="80" />
		</div>
		<p class="note small" class:warn={tooSoon}>
			{#if tooSoon}
				El plan necesita {data.needs[form.level]} semanas y esa carrera cae antes. Sin forzar, llegarías hacia el {full(ready)}.
			{:else if ready}
				Son {data.needs[form.level]} semanas: puedes correrla a partir del {full(ready)}.{form.race ? ' Las que sobran se usan para mantener.' : ''}
			{/if}
		</p>
		<div class="row">
			{#if p}<button type="button" class="btn btn-ghost" onclick={remove} disabled={busy}>{sure ? '¿Seguro? Quitar el plan' : 'Quitar plan'}</button>{/if}
			<button class="btn btn-dark" disabled={busy || form.days.length !== 3}>{p ? 'Guardar' : 'Crear plan'}</button>
		</div>
	</form>
{/if}

{#if p && week}
	<section class="card-hero hero">
		<div class="now">
			{#if p.paused}
				<span class="lbl">Desde la semana del {shortDate(p.paused)}</span>
				<span class="serif big">En pausa</span>
				<p class="say">No cuenta como fallo. Cuando vuelvas, sigues donde ibas o un poco antes, según lo que hayas parado.</p>
				<button class="btn btn-accent go" disabled={busy} onclick={() => op('reanudar')}>Volver a correr</button>
			{:else if p.next}
				<span class="lbl">{today.run?.done ? 'Hoy ya has corrido. Lo siguiente, ' + heroWhen.toLowerCase() : today.gym?.state === 'due' && p.next.days ? `Hoy toca gym${today.gym.routine ? ` (${today.gym.routine})` : ''}. Correr, ${heroWhen.toLowerCase()}` : p.next.days > 0 ? `Hoy no corres. Lo siguiente, ${heroWhen.toLowerCase()}` : heroWhen}</span>
				<span class="serif big">{p.next.title}</span>
				<ol>
					{#each p.next.steps as s}<li>{s}</li>{/each}
				</ol>
				<span class="lbl">{formatDuration(p.next.minutes)} en total{p.next.timed ? '. Ve a un ritmo con el que puedas hablar.' : ', más o menos.'}</span>
			{:else}
				<span class="serif big">{p.ended ? 'Plan terminado' : 'Semana completa'}</span>
				<span class="lbl">{one.format(p.totalKm)} km desde que empezaste.</span>
			{/if}
			{#if !p.paused}<button class="btn btn-accent go" onclick={() => openLog()}><Icon name="check" size={17} stroke={2.4} />{p.doneToday ? 'Editar la de hoy' : 'Apuntar carrera'}</button>{/if}
		</div>
		<div class="road">
			<div class="rt">
				<span class="lbl">Kilómetros corriendo por semana</span>
				<span class="legend"><i class="k-plan"></i>Previstos<i class="k-done"></i>Hechos</span>
			</div>
			<div class="bars" style="--n: {p.weeks.length}">
				{#each p.weeks as w, i (w.monday)}
					<button
						class:sel={i === at}
						class:tip-start={i < p.weeks.length / 4}
						class:tip-end={i > (p.weeks.length * 3) / 4}
						data-tip={weekTip(w)}
						aria-label={weekTip(w)}
						aria-pressed={i === at}
						onclick={() => (picked = i)}
					>
						<span class="bar" style="height: {(w.km / top) * 100}%"></span>
						{#if w.doneKm}<span class="bar did" style="height: {(w.doneKm / top) * 100}%"></span>{/if}
					</button>
				{/each}
			</div>
			<div class="goals">
				{#each p.goals as g (g.label)}
					<div class:done={g.done}>
						<span class="g-t">{#if g.done}<Icon name="check" size={13} stroke={2.6} />{/if}{g.label}</span>
						<span class="lbl">{shortDate(g.date)}</span>
					</div>
				{/each}
			</div>
		</div>
	</section>

	{#if p.advice || p.short > 0}
		<section class="card advice">
			{#if p.advice}<p><strong>{p.advice.title}.</strong> {p.advice.text}</p>{/if}
			{#if p.short > 0}<p><strong>No llegas a la carrera sin forzar.</strong> Al plan le faltan {p.short} {p.short === 1 ? 'semana' : 'semanas'}. Elige otra fecha en «Ajustar plan»; correr más deprisa el plan es lo que lesiona.</p>{/if}
		</section>
	{/if}

	<div class="grid">
		<section class="card">
			<div class="card-head">
				<div>
					<h2 class="card-title">Correr, {week.now ? 'esta semana' : `semana ${week.n}`}</h2>
					<span class="small muted">{week.now ? `${week.n} de ${p.weeks.length}` : `Desde el ${shortDate(week.monday)}`} · {week.phase}</span>
				</div>
				<div class="nav">
					{#if picked !== null && picked !== p.current}<button class="btn btn-sm btn-soft" onclick={() => (picked = null)}>{p.started && !p.ended ? 'Esta' : 'Volver'}</button>{/if}
					<button class="btn btn-sm btn-soft ar" aria-label="Semana anterior" disabled={at === 0} onclick={() => (picked = at - 1)}><Icon name="back" size={15} /></button>
					<button class="btn btn-sm btn-soft ar" aria-label="Semana siguiente" disabled={at === p.weeks.length - 1} onclick={() => (picked = at + 1)}><Icon name="next" size={15} /></button>
				</div>
			</div>
			{#if week.extra}<span class="badge ex">{EXTRA[week.extra]}</span>{/if}
			<ul class="divider-list">
				{#each week.sessions as s (s.date)}
					<li class:done={!!s.run} class:today={s.date === p.today && !s.run}>
						<span class="mark">{#if s.run}<Icon name="check" size={16} stroke={2.6} />{:else}{DAY_LETTER[(daysBetween(week.monday, s.date) + 7) % 7]}{/if}</span>
						<span class="s-t">
							<span class="s-n">{s.title}{#if s.kind === 'larga'}<span class="muted"> · larga</span>{/if}</span>
							<span class="small muted">
								{shortDate(s.run?.date ?? s.date)}{' · '}{#if s.run?.km || s.run?.minutes}{[s.run.km ? `${two.format(s.run.km)} km` : '', s.run.minutes ? formatDuration(s.run.minutes) : ''].filter(Boolean).join(' en ')}{:else if s.run}hecha{:else}{formatDuration(s.minutes)}{/if}
							</span>
						</span>
						{#if s.run || s.date <= p.today}<button class="btn btn-sm btn-soft" onclick={() => openLog(s.run?.date ?? s.date)}>{s.run ? 'Editar' : 'Apuntar'}</button>{/if}
					</li>
				{/each}
			</ul>
			{#if week.now && !p.paused && !week.sessions.some((s) => s.kind === 'carrera')}
				<div class="again">
					{#if p.repeating}
						<span class="small muted">La semana que viene repites esta.</span>
						<button class="btn btn-sm btn-soft" disabled={busy} onclick={() => op('seguir')}>Seguir adelante</button>
					{:else}
						<span class="small muted">{week.extra === 'probar' ? '¿No puedes correr unos días?' : '¿Se te ha hecho larga?'}{p.cfg.race ? ` Te sobran ${p.spare} ${p.spare === 1 ? 'semana' : 'semanas'}.` : ''}</span>
						{#if week.extra !== 'probar'}<button class="btn btn-sm btn-soft" disabled={busy} onclick={() => op('repetir')}>Repetirla</button>{/if}
					{/if}
					<button class="btn btn-sm btn-soft" disabled={busy} onclick={() => op('pausar')}>Pausar</button>
				</div>
			{/if}
		</section>

		<section class="card">
			<div class="card-head">
				<h2 class="card-title">Lo que has corrido</h2>
				<span class="small muted">{one.format(p.totalKm)} km</span>
			</div>
			{#if p.runs.length}
				<ul class="divider-list runs">
					{#each p.runs.slice(0, 6) as r (r.date)}
						<li>
							<span class="s-t">
								<span class="s-n">{r.km ? `${two.format(r.km)} km` : r.minutes ? formatDuration(r.minutes) : 'Sin datos'}</span>
								<span class="small muted">{shortDate(r.date)}{r.km && r.minutes ? ` · ${formatDuration(r.minutes)}` : ''}{r.feel ? ` · ${FEEL[r.feel].toLowerCase()}` : ''}{r.source === 'opengym' ? ' · openGym' : r.source === 'reloj' ? ' · Apple Watch' : ''}</span>
							</span>
							<button class="btn btn-sm btn-soft" onclick={() => openLog(r.date)}>Editar</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="muted small empty">Aquí saldrá cada carrera que apuntes.</p>
			{/if}
		</section>

		<section class="card tips">
			<h2 class="card-title">Para no lesionarte</h2>
			<ul class="small">
				<li>Ve a un ritmo con el que puedas hablar. Si no puedes, anda.</li>
				<li>Los demás días, gym o descanso. Correr a diario no te hace llegar antes.</li>
				<li>Bebe y come andando o parado.</li>
				<li>Si algo duele, para. No es lo mismo que tener agujetas.</li>
			</ul>
			<p class="stop small"><strong>Para y consulta al médico</strong> si notas mareo, dolor en el pecho, palpitaciones o te ahogas más de lo normal. Con dolor en el pecho que no cede o un desmayo, 112.</p>
		</section>
	</div>
{/if}

<Fuerza train={data.train} />

{#if p}
	{#if data.hook}
		<details class="card all">
			<summary>Que el Apple Watch apunte solo las carreras</summary>
			<div class="watch small">
				<p>Son dos automatizaciones en la app Atajos del iPhone. Después solo tienes que empezar y acabar el entreno «Correr» en el reloj: se apunta el tiempo y TARS te pregunta qué tal. Los kilómetros, si los quieres, se añaden aquí.</p>
				<ol>
					<li><b>Con iOS 27:</b> crea un atajo, «Correr empieza». Toca <b>Editar</b> › <b>Automatización</b> y elige el entreno del Apple Watch. Tipo, <i>Correr al aire libre</i>; que salte cuando <i>empieza</i>. Despliega el activador con su flecha y quita <b>Confirmar antes de ejecutar</b>.<br /><b>Con iOS 26 o anterior:</b> pestaña <b>Automatización</b> › <b>+</b>, elige lo mismo y marca <b>Ejecutar inmediatamente</b>.</li>
					<li>Añade <b>Obtener contenido de URL</b> con esta dirección, método <i>POST</i> y cuerpo JSON con un campo de texto <code>evento</code> que valga <code>inicio</code>.</li>
					<li>Haz otra igual para cuando el entreno <i>termina</i>, con <code>evento</code> igual a <code>fin</code>.</li>
					<li>Sal con el iPhone encima: las automatizaciones se ejecutan en él. Si con el móvil bloqueado no se apunta nada, permite que esos atajos se ejecuten bloqueados, en su apartado de privacidad.</li>
				</ol>
				<div class="url"><code>{data.hook}</code><button class="btn btn-sm btn-soft" onclick={copy}>Copiar</button></div>
				<p class="muted">La dirección es secreta: quien la tenga puede apuntarte carreras. En openGym también vale correr, como entreno con un ejercicio de cardio (<i>run</i>); lo que apuntes allí como actividad solo llega si has puesto el token de openGym.</p>
			</div>
		</details>
	{/if}

	<details class="card all">
		<summary>El plan entero, semana a semana</summary>
		<div class="tw">
			<table>
				<thead><tr><th>Semana</th><th>Desde</th><th colspan="3">Salidas</th><th class="r">Km</th></tr></thead>
				<tbody>
					{#each p.weeks as w, i (w.monday)}
						<tr class:nowr={w.now}>
							<td>{w.n}</td>
							<td class="nb">{shortDate(w.monday)}</td>
							{#each w.sessions as s (s.date)}<td class:mutedc={!!s.run}>{s.run ? '✓ ' : ''}{s.title}</td>{/each}
							<td class="r mono">{one.format(w.km)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
{/if}

{#if log}
	<div class="modal" role="dialog" aria-modal="true" aria-labelledby="lg-t">
		<form class="card sheet" onsubmit={saveLog}>
			<h3 id="lg-t">Apuntar carrera</h3>
			<div class="field">
				<label for="l-date">Día</label>
				<DateField id="l-date" bind:value={log.date} max={data.today} required />
			</div>
			<div class="pair">
				<div class="field">
					<label for="l-km">Kilómetros</label>
					<input id="l-km" class="input mono" type="number" inputmode="decimal" min="0.1" max="100" step="any" bind:value={log.km} use:focus />
				</div>
				<div class="field">
					<label for="l-min">Minutos</label>
					<input id="l-min" class="input mono" type="number" inputmode="decimal" min="1" max="1000" step="any" bind:value={log.minutes} />
				</div>
			</div>
			<span class="tiny muted">Si no lo sabes, déjalo vacío: la salida cuenta igual.</span>
			<div class="field">
				<span class="label">¿Cómo ha ido?</span>
				<div class="feel" role="group" aria-label="¿Cómo ha ido?">
					{#each Object.entries(FEEL) as [k, t] (k)}
						<button type="button" class="pill" aria-pressed={log.feel === k} onclick={() => (log!.feel = log!.feel === k ? null : (k as Feel))}>{t}</button>
					{/each}
				</div>
			</div>
			<div class="row">
				{#if p?.runs.some((r) => r.date === log!.date)}<button type="button" class="btn btn-ghost del" onclick={dropLog} disabled={busy}>Borrar</button>{/if}
				<button type="button" class="btn btn-ghost" onclick={() => (log = null)}>Cancelar</button>
				<button class="btn btn-dark" disabled={busy}>Guardar</button>
			</div>
		</form>
	</div>
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 16px;
		flex-wrap: wrap;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.strip {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 8px;
		padding: 14px;
	}
	.strip > div {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 10px;
		border-radius: 16px;
		min-height: 104px;
	}
	.strip > .now {
		background: var(--chip);
	}
	.d-n {
		font-size: 12.5px;
		color: var(--muted);
	}
	.d-n b {
		color: var(--ink);
	}
	.it {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 6px;
		padding: 7px 10px;
		border-radius: 11px;
		border: 1px solid var(--dash);
		font-size: 13px;
		line-height: 1.3;
	}
	.it small {
		font-size: 12px;
		color: var(--muted);
	}
	.it.done {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border-color: transparent;
	}
	.it.done small {
		color: inherit;
	}
	.it.soft {
		border-style: dashed;
		color: var(--muted);
	}
	.it small.rt-n {
		flex-basis: 100%;
		color: inherit;
	}
	.crea {
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 14px 20px;
	}
	.tick {
		width: 44px;
		height: 44px;
		flex: none;
		display: grid;
		place-items: center;
		border-radius: 14px;
		border: 1.5px solid var(--dash);
		background: var(--card-2);
		color: var(--ink);
	}
	.tick:hover {
		border-color: var(--ink);
	}
	.tick.on {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border-color: transparent;
	}
	.c-t {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 1px;
	}
	.c-w {
		display: flex;
		gap: 5px;
	}
	.c-w i {
		width: 28px;
		height: 28px;
		display: grid;
		place-items: center;
		border-radius: 9px;
		border: 1px solid var(--line);
		font-style: normal;
		font-size: 12px;
		color: var(--muted);
	}
	.c-w i.on {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border-color: transparent;
	}
	.rout p {
		margin: 0;
	}
	.rout ul {
		margin: 8px 0 0;
		padding-left: 20px;
		line-height: 1.6;
	}
	.r-in {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
		gap: 14px 20px;
		margin-bottom: 18px;
	}
	.r-in label {
		display: grid;
		gap: 6px;
	}
	.none {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
	}
	.rest {
		font-size: 12.5px;
		color: var(--muted);
	}
	.wide {
		grid-column: 1 / -1;
	}
	.wide p {
		margin: 6px 0 0;
		max-width: 62ch;
	}
	.say {
		margin: 0;
		color: var(--hero-text);
		line-height: 1.55;
	}
	.stop {
		margin: 16px 0 0;
		padding: 12px 14px;
		border-radius: 14px;
		background: var(--danger-bg);
		color: var(--danger-ink);
		line-height: 1.5;
	}
	.watch {
		margin-top: 12px;
		max-width: 76ch;
		line-height: 1.55;
	}
	.watch ol {
		margin: 0;
		color: inherit;
	}
	.url {
		display: flex;
		align-items: center;
		gap: 10px;
		margin: 12px 0;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--chip);
	}
	.url code {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	h1 {
		margin: 0;
		font-size: 52px;
		line-height: 1;
	}
	.setup {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 20px 28px;
		align-items: start;
	}
	.lv {
		display: flex;
	}
	.lv button {
		flex: 1;
		min-height: 36px;
	}
	.days {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: 6px;
	}
	.days button {
		height: 44px;
		border-radius: 12px;
		border: 1px solid var(--line);
		background: var(--card-2);
		font-size: 13px;
		font-weight: 600;
	}
	.days button[aria-pressed='true'] {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border-color: transparent;
	}
	.note {
		grid-column: 1 / -1;
		margin: 0;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--chip);
	}
	.note.warn {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.row {
		display: flex;
		justify-content: flex-end;
		flex-wrap: wrap;
		gap: 8px;
	}
	.setup .row {
		grid-column: 1 / -1;
	}

	.hero {
		display: grid;
		grid-template-columns: minmax(260px, 1fr) minmax(0, 1.7fr);
		gap: 40px;
		padding: 32px 40px;
	}
	.now {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 12px;
		min-width: 0;
	}
	.lbl {
		font-size: 13px;
		color: var(--hero-muted);
	}
	.now > .lbl:first-child::first-letter {
		text-transform: uppercase;
	}
	.big {
		font-size: 60px;
		line-height: 0.95;
		color: var(--hero-ink);
	}
	ol {
		margin: 4px 0;
		padding-left: 20px;
		color: var(--hero-text);
		line-height: 1.6;
	}
	.go {
		margin-top: auto;
	}
	.road {
		display: flex;
		flex-direction: column;
		gap: 14px;
		min-width: 0;
	}
	.rt {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 6px 16px;
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 12px;
		color: var(--hero-muted);
	}
	.legend i {
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}
	.legend i + i,
	.k-done {
		margin-left: 8px;
	}
	.k-plan {
		background: #6a6b73;
	}
	.k-done {
		background: var(--accent);
	}
	.bars {
		flex: 1;
		min-height: 170px;
		display: grid;
		grid-template-columns: repeat(var(--n), minmax(0, 1fr));
		border-bottom: 1px solid var(--hero-line);
	}
	.bars button {
		position: relative;
		border: 0;
		padding: 0;
		background: transparent;
		border-radius: 6px 6px 0 0;
	}
	.bars button.sel {
		background: var(--hero-chip);
	}
	.bar {
		position: absolute;
		bottom: 0;
		left: 1px;
		right: 1px;
		max-width: 14px;
		margin: 0 auto;
		border-radius: 4px 4px 0 0;
		background: #6a6b73;
	}
	.bars button.sel .bar:not(.did),
	.bars button:hover .bar:not(.did) {
		background: #a5a5ab;
	}
	.bar.did {
		background: var(--accent) !important;
	}
	.goals {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(0, 1fr));
		grid-auto-flow: column;
		gap: 12px;
	}
	.goals div {
		display: grid;
		align-content: start;
		gap: 2px;
		min-width: 0;
	}
	.g-t {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 13.5px;
		font-weight: 600;
		color: var(--hero-ink);
	}
	.goals .done .g-t :global(svg) {
		color: var(--accent);
	}

	.advice {
		display: grid;
		gap: 10px;
		border-color: var(--ink);
	}
	.advice p {
		margin: 0;
	}
	.grid {
		display: grid;
		grid-template-columns: 1.25fr 1fr 0.9fr;
		gap: 20px;
		align-items: stretch;
	}
	.nav {
		display: flex;
		gap: 6px;
		align-self: flex-start;
	}
	.ar {
		width: 36px;
		padding: 0;
	}
	.ex {
		margin-bottom: 8px;
		white-space: normal;
	}
	ul.divider-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.divider-list li {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 12px 0;
	}
	.mark {
		width: 38px;
		height: 38px;
		flex: none;
		border-radius: 12px;
		display: grid;
		place-items: center;
		font-size: 13px;
		font-weight: 600;
		color: var(--muted);
		border: 1.5px dashed var(--dash);
	}
	.today .mark {
		border: 1.5px solid var(--ink);
		color: var(--ink);
	}
	.done .mark {
		background: var(--pop-bg);
		color: var(--pop-ink);
		border: 0;
	}
	.s-t {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 1px;
	}
	.s-n {
		font-weight: 600;
	}
	.s-n .muted {
		font-weight: 400;
	}
	.again {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 8px;
		padding-top: 14px;
		border-top: 1px solid var(--line-soft);
	}
	.empty {
		margin: 0;
	}
	.tips ul {
		margin: 14px 0 0;
		padding-left: 18px;
		display: grid;
		gap: 9px;
		line-height: 1.5;
	}
	.all summary {
		cursor: pointer;
		font-weight: 600;
	}
	.tw {
		overflow-x: auto;
		margin-top: 14px;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 13px;
	}
	th {
		text-align: left;
		font-weight: 500;
		color: var(--muted);
	}
	th,
	td {
		padding: 8px 14px 8px 0;
		border-bottom: 1px solid var(--line-soft);
		white-space: nowrap;
	}
	.r {
		text-align: right;
		padding-right: 0;
	}
	.mutedc {
		color: var(--muted);
	}
	.nowr td {
		font-weight: 600;
	}

	.modal {
		position: fixed;
		inset: 0;
		background: rgb(14 15 18 / 0.35);
		display: grid;
		place-items: center;
		z-index: 70;
		padding: 16px;
	}
	.sheet {
		width: min(420px, 100%);
		display: flex;
		flex-direction: column;
		gap: 14px;
		box-shadow: var(--shadow-pop);
	}
	.sheet h3 {
		margin: 0;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 12px;
	}
	.feel {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.del {
		margin-right: auto;
		color: var(--danger-ink);
	}
	@media (max-width: 1100px) {
		.grid {
			grid-template-columns: 1fr 1fr;
		}
		.tips {
			grid-column: 1 / -1;
		}
	}
	@media (max-width: 899px) {
		h1 {
			font-size: 40px;
		}
		.setup,
		.grid,
		.hero {
			grid-template-columns: minmax(0, 1fr);
		}
		.hero {
			gap: 28px;
			padding: 24px 22px;
		}
		.strip {
			grid-template-columns: 1fr;
			gap: 2px;
		}
		.strip > div {
			flex-direction: row;
			align-items: center;
			flex-wrap: wrap;
			min-height: 0;
			padding: 7px 10px;
		}
		.d-n {
			width: 54px;
		}
		.it.done small:not(.rt-n) {
			display: none;
		}
		.it {
			flex: 1 1 auto;
		}
		.it small.rt-n {
			flex-basis: auto;
		}
		.crea {
			flex-wrap: wrap;
			padding: 14px 16px;
		}
		.c-w {
			width: 100%;
			justify-content: space-between;
		}
		.c-w i {
			flex: 1;
		}
		.big {
			font-size: 48px;
		}
		.bars {
			min-height: 130px;
		}
		.g-t {
			font-size: 12px;
			line-height: 1.25;
		}
		.goals .lbl {
			font-size: 11.5px;
		}
		.go {
			align-self: stretch;
			margin-top: 6px;
		}
	}
</style>
