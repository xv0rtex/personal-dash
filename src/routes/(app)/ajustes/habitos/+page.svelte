<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { DAY_LETTER, formatDuration, timeAgo } from '#lib/time.ts';
	import type { Habit } from '#lib/server/habits.ts';

	let { data } = $props();

	type Form = {
		id: number | null;
		name: string;
		kind: 'bool' | 'count' | 'time';
		goal: number | null;
		unit: string;
		/** 0 no, 1 sí, 2 opcional (solo con meta semanal) */
		days: number[];
		reminder_time: string;
		/** null = los días marcados; si no, veces por semana */
		weekly: number | null;
		min_goal: number | null;
		plan: boolean;
		session_min: number;
		slot_from: string;
		slot_to: string;
		early: boolean;
		source: Habit['source'];
		source_ref: string;
	};

	const blank = (): Form => ({
		id: null,
		name: '',
		kind: 'bool',
		goal: null,
		unit: '',
		days: [1, 1, 1, 1, 1, 1, 1],
		reminder_time: '',
		weekly: null,
		min_goal: null,
		plan: false,
		session_min: 60,
		slot_from: '08:00',
		slot_to: '21:30',
		early: false,
		source: 'manual',
		source_ref: ''
	});

	let form = $state<Form>(blank());
	let saving = $state(false);
	let dragging = $state<number | null>(null);
	// svelte-ignore state_referenced_locally
	let order = $state<Habit[]>(data.habits.filter((h) => !h.archived_at));
	let confirmDel = $state<number | null>(null);

	$effect(() => {
		order = data.habits.filter((h) => !h.archived_at);
	});
	const archived = $derived(data.habits.filter((h) => h.archived_at));

	function edit(h: Habit) {
		form = {
			id: h.id,
			name: h.name,
			kind: h.kind,
			goal: h.kind === 'time' && h.goal ? h.goal : h.goal,
			unit: h.unit ?? '',
			days: h.days.split('').map(Number),
			reminder_time: h.reminder_time ?? '',
			weekly: h.weekly,
			min_goal: h.min_goal,
			plan: !!h.plan,
			session_min: h.session_min,
			slot_from: h.slot_from,
			slot_to: h.slot_to,
			early: !!h.early,
			source: h.source,
			source_ref: h.source_ref ?? ''
		};
		document.getElementById('habit-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		const body = {
			name: form.name,
			kind: form.kind,
			goal: form.goal,
			unit: form.unit,
			days: form.days.join(''),
			reminder_time: form.reminder_time || null,
			weekly: form.weekly,
			min_goal: form.min_goal,
			plan: form.plan,
			session_min: form.session_min,
			slot_from: form.slot_from,
			slot_to: form.slot_to,
			early: form.early,
			source: form.source,
			source_ref: form.source_ref
		};
		try {
			if (form.id) await api(`/api/habits/${form.id}`, { method: 'PUT', body });
			else await api('/api/habits', { body });
			ui.toast(form.id ? 'Hábito actualizado' : 'Hábito creado');
			form = blank();
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			saving = false;
		}
	}

	async function archive(h: Habit, value: boolean) {
		try {
			await api(`/api/habits/${h.id}`, { method: 'PATCH', body: { archived: value } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function destroy(h: Habit) {
		if (confirmDel !== h.id) {
			confirmDel = h.id;
			return;
		}
		try {
			await api(`/api/habits/${h.id}`, { method: 'DELETE' });
			confirmDel = null;
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// Reordenar: arrastrar en escritorio, flechas en móvil
	async function persistOrder() {
		try {
			await api('/api/habits/reorder', { body: { ids: order.map((h) => h.id) } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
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

	function rule(h: Habit) {
		const parts: string[] = [];
		if (h.weekly) parts.push(`${h.weekly} ${h.weekly === 1 ? 'vez' : 'veces'} por semana`);
		if (h.kind === 'time' && h.goal) parts.push(`Objetivo ${formatDuration(h.goal)}`);
		if (h.kind === 'count' && h.goal) parts.push(`Objetivo ${h.goal} ${h.unit ?? ''}`);
		if (h.min_goal) parts.push(`Mínimo ${h.min_goal} ${h.kind === 'count' ? (h.unit ?? '') : 'min'}`);
		if (h.plan && h.weekly) parts.push(h.early ? 'Antes de trabajar' : 'Con hueco en el calendario');
		if (h.source === 'opengym') parts.push(h.source_ref === 'cardio' ? 'Se marca con el cardio de openGym' : h.source_ref === 'strength' ? 'Se marca con la fuerza de openGym' : 'Se marca con openGym');
		if (h.source === 'webhook') parts.push('Se marca por webhook');
		if (h.source === 'ha') parts.push(`Sensor ${h.source_ref}`);
		if (h.source === 'health') parts.push(`Salud del iPhone (${h.source_ref === 'sleep' ? 'sueño' : 'pasos'})`);
		if (h.reminder_time) parts.push(`Aviso a las ${h.reminder_time}`);
		return parts.join(' · ') || 'Sí / No';
	}

	// Salud del iPhone: elegir el dato ajusta el tipo, la unidad y un objetivo razonable
	function pickHealth(metric: 'steps' | 'sleep') {
		form.source_ref = metric;
		// Los valores por defecto del otro dato se cambian; lo que hayas escrito tú, no
		const fresh = (v: unknown, other: unknown) => !v || v === other;
		if (metric === 'steps') {
			form.kind = 'count';
			form.unit = 'pasos';
			if (fresh(form.goal, 450)) form.goal = 8000;
			if (fresh(form.name.trim(), 'Dormir')) form.name = 'Pasos';
		} else {
			form.kind = 'time';
			if (fresh(form.goal, 8000)) form.goal = 450;
			if (fresh(form.name.trim(), 'Pasos')) form.name = 'Dormir';
		}
	}
	$effect(() => {
		if (form.source === 'health' && form.source_ref !== 'steps' && form.source_ref !== 'sleep') pickHealth('steps');
	});

	/** Con meta semanal, cada día pasa por sí, opcional y no */
	function tapDay(i: number) {
		form.days[i] = form.weekly === null ? (form.days[i] ? 0 : 1) : (form.days[i] + 1) % 3;
	}
	const DAY_STATE = ['no', 'sí', 'opcional'];
	function fixed() {
		form.weekly = null;
		form.days = form.days.map((d) => (d === 2 ? 0 : d));
	}
	// Al pasar a madrugar, el tramo normal queda de plan B: fuera de las horas de trabajo
	function toggleEarly() {
		if (form.early && form.slot_from === '08:00') form.slot_from = '18:00';
		else if (!form.early && form.slot_from === '18:00') form.slot_from = '08:00';
	}

	// svelte-ignore state_referenced_locally
	let am = $state(structuredClone(data.mornings));
	let savingAm = $state(false);
	const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
	const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
	/** Los hábitos de antes de trabajar, con su hora de cada día */
	const early = $derived(
		order
			.filter((h) => h.early && h.plan && h.weekly)
			.map((h) => ({
				id: h.id,
				name: h.name,
				days: am.work.flatMap((w, i) => {
					if (!w || h.days[i] === '0') return [];
					const end = mins(w) - (am.before || 0);
					const start = Math.floor((end - h.session_min) / 5) * 5;
					return [{ day: DAY_LETTER[i], ok: !!am.from && start >= mins(am.from), start: hm(Math.max(0, start)), end: hm(Math.max(0, start + h.session_min)), up: hm(Math.max(0, start - (am.prep || 0))) }];
				})
			}))
			.filter((h) => h.days.length)
	);
	async function saveMornings(e: SubmitEvent) {
		e.preventDefault();
		savingAm = true;
		try {
			await api('/api/habits/mornings', { method: 'PUT', body: am });
			ui.toast('Mañanas guardadas');
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			savingAm = false;
		}
	}

	const hookUrl = (h: Habit) => `${data.origin}/api/hooks/habit/${h.webhook_token}`;
	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			ui.toast('URL copiada');
		} catch {
			ui.toast(text);
		}
	}
</script>

<svelte:head><title>Hábitos · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Hábitos</h1>
		<p>Arrastra para cambiar el orden en el dashboard. Archivar un hábito lo quita de Hoy pero conserva su historial y sus rachas.</p>
	</div>
</div>

<div class="cols">
	<div class="left">
	<section class="card list">
		{#each order as h, i (h.id)}
			<div
				class="item"
				class:drag={dragging === i}
				draggable="true"
				role="listitem"
				ondragstart={() => (dragging = i)}
				ondragover={(e) => onDragOver(e, i)}
				ondragend={() => {
					dragging = null;
					persistOrder();
				}}
			>
				<span class="handle" aria-hidden="true"><Icon name="drag" size={18} stroke={3} /></span>
				<div class="ini">{h.name.slice(0, 1).toUpperCase()}</div>
				<div class="info">
					<span class="name" translate="no">{h.name}</span>
					<span class="small muted">{rule(h)}</span>
					{#if h.source === 'opengym'}
						{@const ping = data.pings[h.id]}
						<span class="small muted">
							{#if !ping}Aún no ha llegado nada de openGym{:else if ping.test}Prueba de openGym recibida · {timeAgo(ping.at)}{:else if ping.counted}Último entreno recibido · {timeAgo(ping.at)}{:else}openGym conectado · {timeAgo(ping.at)}{/if}
						</span>
					{/if}
					{#if (h.source === 'webhook' || h.source === 'opengym') && h.webhook_token}
						<button class="hook mono" onclick={() => copy(hookUrl(h))} title="Copiar URL del webhook">POST …/hooks/habit/{h.webhook_token.slice(0, 6)}… · copiar</button>
					{/if}
				</div>
				<div class="dd" aria-label="Días">
					{#each h.days.split('') as c, di}
						<span class:on={c === '1'} class:opt={c === '2'} title={c === '2' ? 'Opcional' : undefined}>{DAY_LETTER[di]}</span>
					{/each}
				</div>
				<div class="acts">
					<button class="arrow" aria-label="Subir" onclick={() => move(i, -1)} disabled={i === 0}>↑</button>
					<button class="arrow" aria-label="Bajar" onclick={() => move(i, 1)} disabled={i === order.length - 1}>↓</button>
					<button class="btn btn-sm" onclick={() => edit(h)}>Editar</button>
					<button class="btn btn-sm btn-ghost" onclick={() => archive(h, true)}>Archivar</button>
				</div>
			</div>
		{:else}
			<p class="muted">No tienes hábitos activos.</p>
		{/each}

		{#if archived.length}
			<h3 class="tiny muted arch">Archivados</h3>
			{#each archived as h (h.id)}
				<div class="item archived">
					<div class="info">
						<span class="name" translate="no">{h.name}</span>
					</div>
					<div class="acts">
						<button class="btn btn-sm" onclick={() => archive(h, false)}>Restaurar</button>
						<button class="btn btn-sm" class:btn-danger={confirmDel === h.id} onclick={() => destroy(h)}>{confirmDel === h.id ? '¿Borrar historial?' : 'Borrar'}</button>
					</div>
				</div>
			{/each}
		{/if}
	</section>

	<form class="card am" onsubmit={saveMornings}>
		<div>
			<h2>Tus mañanas</h2>
			<p class="small muted">Para los hábitos de antes de trabajar. Deja en blanco los días que no trabajas. Si ese día tienes un traslado antes, manda la hora de salir.</p>
		</div>
		<div class="hours">
			{#each DAY_LETTER as l, i}
				<label><span>{l}</span><TimeField bind:value={am.work[i]} class="input mono" placeholder="–" aria-label="Empiezo a trabajar, {l}" /></label>
			{/each}
		</div>
		<div class="opts">
			<label><span>Desayuno y ducha (min)</span><input class="input mono" type="number" min="0" max="180" step="5" bind:value={am.before} required /></label>
			<label><span>Me levanto antes (min)</span><input class="input mono" type="number" min="0" max="120" step="5" bind:value={am.prep} required /></label>
			<label><span>Nunca antes de las</span><TimeField bind:value={am.from} class="input mono" required /></label>
		</div>
		{#if early.length}
			<div class="res" aria-live="polite">
				{#each early as h (h.id)}
					<p class="small">
						<b translate="no">{h.name}</b>
						{#each h.days as d}
							<span class="slot">{d.day} {#if d.ok}<span class="mono">{d.start}–{d.end}</span> · en pie <span class="mono">{d.up}</span>{:else}no cabe, va al plan B{/if}</span>
						{/each}
					</p>
				{/each}
			</div>
		{/if}
		<label class="ask light">
			<input type="checkbox" bind:checked={am.remind} />
			<span>Avísame la noche antes y al levantarme, aunque sea hora de silencio</span>
		</label>
		<p class="small muted">{#if data.calls}La noche antes puedes pedirle que te llame para despertarte.{' '}{/if}La alarma del iPhone la pones tú: el dashboard no puede tocarla.</p>
		<button class="btn" disabled={savingAm}>{savingAm ? 'Guardando…' : 'Guardar mañanas'}</button>
	</form>
	</div>

	<form id="habit-form" class="card-hero editor" onsubmit={save}>
		<div class="eh">
			<span class="serif et">{form.id ? 'Editar hábito' : 'Nuevo hábito'}</span>
			{#if form.id}<button type="button" class="ghost" onclick={() => (form = blank())}>Cancelar</button>{/if}
		</div>
		<div class="f">
			<label for="hname">Nombre</label>
			<input id="hname" class="dark" bind:value={form.name} required maxlength="60" placeholder="Ej. Beber 2 L de agua" />
		</div>
		<div class="f">
			<span class="lbl">Tipo</span>
			<div class="segd" role="group" aria-label="Tipo">
				<button type="button" aria-pressed={form.kind === 'bool'} onclick={() => (form.kind = 'bool')}>Sí / No</button>
				<button type="button" aria-pressed={form.kind === 'count'} onclick={() => (form.kind = 'count')}>Cantidad</button>
				<button type="button" aria-pressed={form.kind === 'time'} onclick={() => (form.kind = 'time')}>Tiempo</button>
			</div>
		</div>
		<div class="f">
			<span class="lbl">Con qué frecuencia</span>
			<div class="segd" role="group" aria-label="Con qué frecuencia">
				<button type="button" aria-pressed={form.weekly === null} onclick={fixed}>Días fijos</button>
				<button type="button" aria-pressed={form.weekly !== null} onclick={() => (form.weekly ??= 3)}>Veces por semana</button>
			</div>
			{#if form.weekly !== null}
				<div class="step">
					<button type="button" aria-label="Una vez menos" disabled={form.weekly <= 1} onclick={() => form.weekly!--}>−</button>
					<span><b class="serif">{form.weekly}</b> {form.weekly === 1 ? 'vez' : 'veces'} por semana</span>
					<button type="button" aria-label="Una vez más" disabled={form.weekly >= form.days.filter(Boolean).length} onclick={() => form.weekly!++}>+</button>
				</div>
				<span class="hint">Da igual qué días: la racha cuenta semanas y no se rompe por un mal día.</span>
			{/if}
		</div>
		<div class="f">
			<span class="lbl">{form.weekly === null ? 'Qué días' : 'Qué días puedes'}</span>
			<div class="week">
				{#each DAY_LETTER as l, i}
					<button type="button" class:opt={form.days[i] === 2} aria-pressed={form.days[i] === 1} aria-label="Día {l}: {DAY_STATE[form.days[i]]}" onclick={() => tapDay(i)}>{l}</button>
				{/each}
			</div>
			{#if form.weekly !== null}<span class="hint">Púlsalo otra vez para hacerlo opcional (borde discontinuo): si vas, suma; si no, no pasa nada.</span>{/if}
		</div>
		<div class="two">
			{#if form.kind !== 'bool'}
				<div class="f">
					<label for="hgoal">{form.kind === 'time' ? 'Objetivo (min)' : 'Objetivo'}</label>
					<input id="hgoal" class="dark mono" type="number" min="1" step="any" bind:value={form.goal} required />
				</div>
				{#if form.kind === 'count'}
					<div class="f">
						<label for="hunit">Unidad</label>
						<input id="hunit" class="dark" bind:value={form.unit} placeholder="vasos, páginas…" maxlength="20" />
					</div>
				{/if}
			{/if}
			<div class="f">
				<label for="hmin">{form.kind === 'count' ? 'Con esto ya cuenta' : 'Con estos min ya cuenta'}</label>
				<input id="hmin" class="dark mono" type="number" min="1" step="any" bind:value={form.min_goal} placeholder="opcional" />
			</div>
			<div class="f">
				<label for="hrem">Recordarme a las</label>
				<TimeField id="hrem" class="dark mono" bind:value={form.reminder_time} disabled={!data.ha} />
			</div>
		</div>
		{#if form.weekly !== null}
			<div class="f plan">
				<label class="ask">
					<input type="checkbox" bind:checked={form.plan} />
					<span>TARS le busca hueco en mi calendario</span>
				</label>
				{#if form.plan}
					<label class="ask">
						<input type="checkbox" bind:checked={form.early} onchange={toggleEarly} />
						<span>Mejor antes de trabajar</span>
					</label>
					<div class="three">
						<div class="f">
							<label for="hses">Dura (min)</label>
							<input id="hses" class="dark mono" type="number" min="10" max="240" step="5" bind:value={form.session_min} required />
						</div>
						<div class="f">
							<label for="hfrom">{form.early ? 'Si falla, desde' : 'Desde'}</label>
							<TimeField id="hfrom" class="dark mono" bind:value={form.slot_from} />
						</div>
						<div class="f">
							<label for="hto">Hasta</label>
							<TimeField id="hto" class="dark mono" bind:value={form.slot_to} />
						</div>
					</div>
					<span class="hint">
						{#if data.calendar}Los domingos te propone la semana y la reserva cuando la aceptas. Si pasa una hora de la sesión y no consta, la cambia a otro hueco y te avisa.{' '}{#if form.early}La hora de cada mañana sale de «Tus mañanas»; si ese día no cabe o te la saltas, va a las horas de aquí arriba.{:else}En la duración, cuenta también ir y volver.{/if}{:else}Para esto, conecta tu calendario en <a href="/ajustes/integraciones">Integraciones</a>.{/if}
					</span>
				{/if}
			</div>
		{/if}
		<div class="f">
			<label for="hsrc">Se marca solo con</label>
			<select id="hsrc" class="dark" bind:value={form.source}>
				<option value="manual">Nada (manual)</option>
				<option value="opengym">openGym (al terminar un entreno)</option>
				<option value="webhook">Webhook (atajos de iOS, HA…)</option>
				<option value="ha" disabled={!data.ha}>Sensor de Home Assistant</option>
				<option value="health">Salud del iPhone (pasos o sueño, con un atajo)</option>
			</select>
		</div>
		{#if form.source === 'ha'}
			<div class="f">
				<label for="href">Entidad del sensor</label>
				<input id="href" class="dark mono" bind:value={form.source_ref} placeholder="sensor.horas_de_sueno" required />
				<span class="hint">El valor se lee cada 10 min. Debe ir en la misma unidad que el objetivo{form.kind === 'time' ? ' (minutos)' : ''}.</span>
			</div>
		{:else if form.source === 'health'}
			<div class="f">
				<span class="lbl">Qué dato de Salud</span>
				<div class="segd" role="group" aria-label="Dato de Salud">
					<button type="button" aria-pressed={form.source_ref === 'steps'} onclick={() => pickHealth('steps')}>Pasos del día</button>
					<button type="button" aria-pressed={form.source_ref === 'sleep'} onclick={() => pickHealth('sleep')}>Horas de sueño</button>
				</div>
				<span class="hint">
					{form.source_ref === 'sleep'
						? 'Cuenta lo que dormiste la noche anterior (sin los ratos despierto); el objetivo va en minutos (450 = 7 h 30 min).'
						: 'El total de pasos del día, como en la app Salud.'}
					Un atajo del iPhone lo manda a <code>{data.origin}/api/v1/health</code> con un token de
					<a href="/ajustes/apps">Apps y tokens</a> con permiso «Salud».
				</span>
				<details class="guide">
					<summary>Cómo hacer el atajo</summary>
					<ol>
						<li>En <a href="/ajustes/apps">Apps y tokens</a>, crea un token con el permiso <b>Salud</b> y cópialo.</li>
						<li>
							App Atajos › nuevo atajo:
							<b>Buscar muestras de salud</b> donde <i>Tipo</i> es <i>Pasos</i> y <i>Fecha de inicio</i> es <i>hoy</i>, con <i>Agrupar por: Día</i>
							(así no cuenta dos veces lo del reloj y el móvil). Detrás, <b>Calcular estadísticas</b> › <i>Suma</i>.
						</li>
						<li>
							<b>Buscar muestras de salud</b> donde <i>Tipo</i> es <i>Análisis del sueño</i> y <i>Fecha de finalización</i> está en <i>el último día</i>.
							Detrás, <b>Repetir con cada elemento</b> y dentro un <b>Texto</b> con:
							<code>Fecha de inicio;Fecha de finalización;Valor</code> del <i>Elemento repetido</i> (en las dos fechas toca la variable y pon
							<i>Formato de fecha: ISO 8601</i> e <i>Incluir hora</i>). Al salir del bucle, <b>Combinar texto</b> con <i>Salto de línea</i>.
						</li>
						<li>
							<b>Obtener contenido de URL</b>: <code>{data.origin}/api/v1/health</code>, método <i>POST</i>, cabecera
							<code>Authorization</code> = <code>Bearer</code> + espacio + tu token, y cuerpo <i>JSON</i> con <code>steps</code> (Número: las
							estadísticas) y <code>sleep</code> (Texto: el texto combinado).
						</li>
						<li>Opcional: <b>Obtener valor de diccionario</b> <code>message</code> y <b>Mostrar notificación</b>, para ver qué ha apuntado.</li>
						<li>
							Automatización › <i>Hora del día</i> › 23:45, diariamente, <i>Ejecutar inmediatamente</i> con este atajo. Si quieres ver el sueño
							por la mañana, añade otra a las 10:00: cada envío sustituye al anterior, no suma.
						</li>
					</ol>
				</details>
			</div>
		{:else if form.source === 'opengym'}
			<div class="f">
				<span class="lbl">Qué entrenos cuentan</span>
				<div class="segd" role="group" aria-label="Qué entrenos cuentan">
					<button type="button" aria-pressed={form.source_ref !== 'strength' && form.source_ref !== 'cardio'} onclick={() => (form.source_ref = '')}>Todos</button>
					<button type="button" aria-pressed={form.source_ref === 'strength'} onclick={() => (form.source_ref = 'strength')}>Fuerza</button>
					<button type="button" aria-pressed={form.source_ref === 'cardio'} onclick={() => (form.source_ref = 'cardio')}>Solo cardio</button>
				</div>
				{#if form.source_ref === 'cardio'}<span class="hint">Correr tiene que ir como entreno, con un ejercicio de cardio. Lo que apuntes en openGym como actividad no lo manda.</span>{/if}
				<span class="hint">Cada entreno que termines en openGym marca el día en que lo hiciste.{#if form.kind === 'bool' && form.min_goal}{' '}Los de menos de {form.min_goal} min no cuentan.{/if}</span>
				<details class="guide" open>
					<summary>Cómo conectarlo</summary>
					<ol>
						<li>Guarda este hábito y copia la URL que sale debajo de su nombre.</li>
						<li>En el <code>.env</code> de openGym pon <code>INTEGRATIONS=webhook</code> y haz <code>docker compose pull && docker compose up -d</code> en su carpeta. Hace falta la versión 1.4.4 o posterior.</li>
						<li>En openGym: <i>Settings › Integrations › Webhooks › Connect</i>. Pega la URL y deja marcado solo <i>Workout finished</i>.</li>
						<li>Pulsa <i>Send test event</i>: aquí saldrá «Prueba de openGym recibida». La prueba no marca el hábito.</li>
					</ol>
				</details>
			</div>
		{:else if form.source === 'webhook'}
			<span class="hint">Al guardar se genera una URL secreta. Un POST a esa URL marca el hábito (puedes mandar {'{"value": 30}'}).</span>
		{/if}
		<button class="btn btn-accent big" disabled={saving}>{saving ? 'Guardando…' : form.id ? 'Guardar cambios' : 'Crear hábito'}</button>
	</form>
</div>

<style>
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: 20px;
		align-items: flex-start;
	}
	.left {
		flex: 3 1 520px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.am {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.am p {
		margin: 0;
	}
	.am h2 {
		font-size: 18px;
		margin-bottom: 4px;
	}
	.am label:not(.ask) {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		font-size: 12px;
		color: var(--muted);
	}
	.am :global(.input) {
		width: 100%;
		min-width: 0;
	}
	.hours {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 8px;
	}
	.hours label {
		text-align: center;
		font-weight: 600;
	}
	.hours :global(.input) {
		text-align: center;
		padding-inline: 4px;
	}
	.opts {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
		align-items: end;
	}
	.res {
		background: var(--chip);
		border-radius: 14px;
		padding: 12px 14px;
		display: grid;
		gap: 8px;
	}
	.res p {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 14px;
	}
	.slot {
		white-space: nowrap;
	}
	.am .btn {
		align-self: flex-start;
	}
	.ask.light {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		font-size: 14px;
		cursor: pointer;
	}
	.list {
		padding-top: 8px;
		padding-bottom: 8px;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 14px;
		padding: 16px 0;
		border-bottom: 1px solid var(--line-soft);
		background: var(--card);
	}
	.item.drag {
		opacity: 0.4;
	}
	.handle {
		cursor: grab;
		color: var(--muted-2);
		display: grid;
		place-items: center;
		width: 24px;
	}
	.ini {
		width: 44px;
		height: 44px;
		border-radius: 14px;
		background: var(--hero);
		color: var(--accent);
		display: grid;
		place-items: center;
		font-weight: 700;
	}
	.info {
		flex: 1 1 140px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
	}
	.name {
		font-size: 15px;
		font-weight: 600;
	}
	.hook {
		align-self: flex-start;
		border: 0;
		background: var(--chip);
		border-radius: 8px;
		padding: 4px 8px;
		font-size: 11px;
		color: var(--muted);
	}
	.dd {
		display: flex;
		gap: 2px;
	}
	.dd span {
		width: 21px;
		height: 21px;
		border-radius: 7px;
		display: grid;
		place-items: center;
		font-size: 11px;
		font-weight: 600;
		background: var(--chip);
		color: var(--muted-2);
	}
	.dd span.on {
		background: var(--ink);
		color: var(--bg);
	}
	.dd span.opt {
		background: transparent;
		border: 1px dashed var(--muted-2);
		color: var(--ink);
	}
	.acts {
		margin-left: auto;
		display: flex;
		gap: 4px;
		align-items: center;
	}
	.arrow {
		width: 32px;
		height: 36px;
		border: 0;
		background: transparent;
		color: var(--muted);
		border-radius: 8px;
		display: none;
	}
	.arch {
		margin: 20px 0 0;
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.archived .name {
		color: var(--muted);
	}
	.editor {
		flex: 2 1 340px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 24px;
		position: sticky;
		top: 20px;
	}
	.eh {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.et {
		font-size: 32px;
		line-height: 1;
	}
	.ghost {
		border: 1px solid var(--hero-line);
		background: transparent;
		color: var(--hero-ink);
		border-radius: 999px;
		padding: 8px 14px;
		font-size: 13px;
	}
	.f {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		flex: 1;
	}
	.f label,
	.lbl {
		font-size: 12px;
		color: var(--hero-muted);
	}
	/* :global para los campos de fecha y hora (DateField, TimeField), que son otro componente */
	.dark,
	:global(input.dark.fmt-field) {
		height: 46px;
		border: 1px solid var(--hero-line);
		border-radius: 12px;
		padding: 0 14px;
		font-size: 14px;
		color: #fff;
		background: #1e1f24;
		color-scheme: dark;
		width: 100%;
	}
	.dark:focus,
	:global(input.dark.fmt-field:focus) {
		outline: none;
		border-color: var(--accent);
	}
	.segd {
		display: flex;
		gap: 4px;
		background: var(--hero-chip);
		border-radius: 12px;
		padding: 4px;
	}
	.segd button {
		flex: 1;
		border: 0;
		border-radius: 9px;
		padding: 10px 0;
		font-size: 13px;
		background: transparent;
		color: var(--hero-ink);
	}
	.segd button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.week {
		display: flex;
		gap: 6px;
	}
	.week button {
		flex: 1;
		height: 40px;
		border-radius: 10px;
		font-size: 13px;
		font-weight: 600;
		border: 1px solid var(--hero-line);
		background: transparent;
		color: var(--hero-muted);
	}
	.week button[aria-pressed='true'] {
		border-color: transparent;
		background: var(--hero-ink);
		color: var(--hero);
	}
	.week button.opt {
		border: 1px dashed var(--accent);
		color: var(--accent);
	}
	.step {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		font-size: 14px;
		color: var(--hero-ink);
	}
	.step b {
		font-size: 30px;
		font-weight: 400;
		line-height: 1;
		margin-right: 4px;
	}
	.step button {
		width: 44px;
		height: 44px;
		border-radius: 12px;
		border: 1px solid var(--hero-line);
		background: transparent;
		color: var(--hero-ink);
		font-size: 20px;
	}
	.step button:disabled {
		opacity: 0.35;
	}
	.plan {
		gap: 12px;
	}
	.f .ask {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		font-size: 14px;
		color: var(--hero-ink);
		cursor: pointer;
	}
	.ask input {
		width: 20px;
		height: 20px;
		accent-color: var(--accent);
		flex-shrink: 0;
	}
	.three {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 10px;
	}
	.two {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
	}
	.hint {
		font-size: 12px;
		color: var(--hero-muted);
		line-height: 1.5;
	}
	.hint a,
	.guide a {
		color: var(--accent);
	}
	.hint code,
	.guide code {
		font-size: 11px;
		overflow-wrap: anywhere;
	}
	.guide {
		margin-top: 6px;
		font-size: 12.5px;
		color: var(--hero-ink);
		line-height: 1.55;
	}
	.guide summary {
		cursor: pointer;
		color: var(--accent);
		font-weight: 600;
		padding: 4px 0;
	}
	.guide ol {
		margin: 6px 0 0;
		padding-left: 18px;
		display: grid;
		gap: 8px;
	}
	.big {
		height: 52px;
		border-radius: 16px;
		font-size: 15px;
	}
	@media (hover: none) {
		.handle {
			display: none;
		}
		.arrow {
			display: block;
		}
	}
	@media (max-width: 520px) {
		.hours {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}
	@media (max-width: 899px) {
		.editor {
			position: static;
		}
	}
</style>
