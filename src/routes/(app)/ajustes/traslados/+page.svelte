<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { DAY_LETTER, DAY_NAMES, formatDuration, hhmmToMinutes, longDate, minutesToHHMM, todayISO, weekdayOf } from '#lib/time.ts';

	let { data } = $props();

	type Mode = 'transit' | 'drive' | 'moto' | 'walk';
	const MODES: { id: Mode; label: string; icon: string }[] = [
		{ id: 'transit', label: 'Transporte', icon: 'train' },
		{ id: 'drive', label: 'Coche', icon: 'car' },
		{ id: 'moto', label: 'Moto', icon: 'moto' },
		{ id: 'walk', label: 'Andando', icon: 'walk' }
	];
	const OTHER = '__otra__';

	// ---- Nuevo traslado ----
	const blank = () => ({
		title: '',
		dest: data.places[1]?.label ?? '',
		destOther: '',
		date: todayISO(),
		repeat: false,
		weekdays: [false, false, false, false, false, false, false],
		until: '',
		anchor: 'arrive' as 'arrive' | 'leave',
		arrive: '09:00',
		end: '',
		mode: 'transit' as Mode,
		leadMode: (data.maps ? 'auto' : 'fixed') as 'auto' | 'fixed',
		lead: 60,
		from: '',
		fromOther: ''
	});
	let f = $state(blank());
	let saving = $state(false);

	const leavePreview = $derived(
		f.anchor === 'arrive' && f.leadMode === 'fixed' && f.lead > 0 ? minutesToHHMM(hhmmToMinutes(f.arrive) - f.lead) : null
	);

	$effect(() => {
		// Al elegir una fecha, preselecciona ese día de la semana para repetir
		if (f.repeat && !editing && !f.weekdays.some(Boolean) && f.date) f.weekdays[weekdayOf(f.date)] = true;
	});

	// ---- Editar ----
	type T = (typeof data.trips)[number];
	let editing = $state<null | { trip: T; scope: 'one' | 'all' }>(null);
	let formEl = $state<HTMLFormElement>();
	const isPlace = (x: string) => data.places.find((p) => p.label.toLowerCase() === x.trim().toLowerCase())?.label;

	function startEdit(t: T) {
		const dest = isPlace(t.to_label);
		const from = t.from ? isPlace(t.from) : '';
		f = {
			...blank(),
			title: t.title,
			dest: dest ?? OTHER,
			destOther: dest ? '' : t.to_address,
			date: t.date,
			anchor: t.anchor,
			arrive: t.anchor === 'leave' ? t.leave : t.arrive_time,
			end: t.end_time ?? '',
			mode: t.mode,
			leadMode: t.fixedLead ? 'fixed' : data.maps ? 'auto' : 'fixed',
			lead: t.fixedLead ?? 60,
			from: t.from ? (from ?? OTHER) : '',
			fromOther: t.from && !from ? t.from : ''
		};
		editing = { trip: t, scope: 'one' };
		asking = null;
		formEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	let loadingSeries = $state(false);
	async function setScope(scope: 'one' | 'all') {
		if (!editing) return;
		editing.scope = scope;
		if (scope === 'all' && editing.trip.seriesId) {
			loadingSeries = true;
			try {
				const r = await api<{ weekdays: number[]; until: string | null }>(`/api/trips?series=${encodeURIComponent(editing.trip.seriesId)}`, { method: 'GET' });
				f.weekdays = f.weekdays.map((_, i) => r.weekdays.includes(i));
				f.until = r.until ?? '';
				f.repeat = true;
			} catch (e) {
				ui.error(e);
			} finally {
				loadingSeries = false;
			}
		} else {
			f.repeat = false;
		}
	}

	function cancelEdit() {
		editing = null;
		f = blank();
	}

	const series = $derived(!!editing?.trip.seriesId);
	const showDate = $derived(!(series && editing?.scope === 'all'));
	const showRepeatToggle = $derived(!editing || !series);
	const showWeekdays = $derived(f.repeat || (series && editing?.scope === 'all'));

	async function create(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		try {
			const weekdays = f.weekdays.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
			if (showWeekdays && !weekdays.length) throw new Error('Elige qué días se repite');
			const ed = editing;
			await api('/api/trips', {
				method: ed ? 'PATCH' : 'POST',
				body: {
					...(ed ? { id: ed.trip.id, seriesId: ed.trip.seriesId, scope: ed.scope } : {}),
					title: f.title.trim(),
					destination: f.dest === OTHER ? f.destOther.trim() : f.dest,
					date: f.date,
					anchor: f.anchor,
					arrive: f.arrive,
					end: f.end || null,
					mode: f.mode,
					lead: f.anchor === 'arrive' && f.leadMode === 'fixed' ? f.lead : null,
					from: f.from === OTHER ? f.fromOther.trim() : f.from || null,
					weekdays: showWeekdays ? weekdays : undefined,
					until: showWeekdays && f.until ? f.until : null
				}
			});
			ui.toast(ed ? (ed.scope === 'all' ? 'Serie cambiada' : 'Traslado cambiado') : 'Traslado añadido al calendario');
			editing = null;
			f = blank();
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			saving = false;
		}
	}

	// ---- Próximos ----
	const byDate = $derived.by(() => {
		const m = new Map<string, T[]>();
		for (const t of data.trips) {
			if (!m.has(t.date)) m.set(t.date, []);
			m.get(t.date)!.push(t);
		}
		return [...m.entries()];
	});
	let asking = $state<string | null>(null);

	async function remove(t: T, scope: 'one' | 'all') {
		try {
			await api('/api/trips', { method: 'DELETE', body: { id: t.id, seriesId: t.seriesId, scope } });
			asking = null;
			ui.toast(scope === 'all' ? 'Serie eliminada' : 'Traslado quitado ese día');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Ajustes ----
	const snapPlaces = () => structuredClone(data.places);
	const snapSettings = () => ({
		calendarId: data.calendarId,
		margin: data.margin,
		defaultMinutes: data.defaultMinutes,
		notify: data.notify,
		notifyBefore: data.notifyBefore,
		fromCalendar: data.fromCalendar,
		eventMode: data.eventMode
	});
	let places = $state(snapPlaces());
	let settings = $state(snapSettings());
	let dirty = $state(false);
	$effect(() => {
		places = snapPlaces();
		settings = snapSettings();
		dirty = false;
	});

	async function saveSettings(extra: Record<string, unknown> = {}) {
		try {
			await api('/api/trips/settings', { method: 'PUT', body: { ...settings, places, ...extra } });
			ui.toast('Guardado');
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function chooseCalendar(id: string) {
		settings.calendarId = id;
		await saveSettings({ calendarId: id });
	}

	let importing = $state(false);
	async function importLegacy() {
		importing = true;
		try {
			const r = await api<{ created: number }>('/api/trips/import', { body: {} });
			ui.toast(`${r.created} traslados semanales creados`);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			importing = false;
		}
	}

	const modeIcon = (m: Mode) => MODES.find((x) => x.id === m)?.icon ?? 'train';
</script>

<svelte:head><title>Traslados · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>Traslados</h1>
		<p>Viven en un calendario de Google, así que también los ves desde el móvil. Cada evento es un traslado: el <strong>título</strong> es el nombre, el <strong>inicio</strong> la hora a la que tienes que llegar, la <strong>ubicación</strong> el destino y la <strong>descripción</strong> el modo (y, si quieres, «Salir 60 min antes»). Si no tienes hora de llegada (salir del trabajo a casa), escribe «Salgo a esta hora» en la descripción o empieza el título por «Salgo»: entonces el inicio es cuándo sales y se calcula cuándo llegas.</p>
	</div>
</div>

{#if !data.google}
	<section class="card note">
		<Icon name="link" size={18} />
		<span>Conecta primero Google Calendar en <a href="/ajustes/integraciones">Integraciones</a>.</span>
	</section>
{:else}
	<section class="card cal">
		<div class="field grow">
			<label for="cal">Calendario de traslados</label>
			<select id="cal" class="input" value={settings.calendarId} onchange={(e) => chooseCalendar(e.currentTarget.value)}>
				<option value="" disabled>Elige un calendario…</option>
				{#each data.calendars as c}
					<option value={c.id}>{c.name}{c.primary ? ' (principal)' : ''}</option>
				{/each}
			</select>
		</div>
		<p class="small muted hint">
			Te recomiendo uno solo para esto: en Google Calendar, <em>Otros calendarios › + › Crear calendario</em>, llámalo «Traslados» y elígelo aquí. Aparecerá también en tu agenda.
		</p>
	</section>

	{#if data.calendarId}
		<section class="card fromcal">
			<div class="fc-row">
				<div>
					<h2 class="card-title">Eventos con ubicación</h2>
					<p class="small muted">
						Los eventos de {data.sourceName ? `«${data.sourceName}»` : 'tu calendario principal'} que tengan ubicación también cuentan como traslado: te calculo
						cuándo salir. No entran los de todo el día, los online (Meet, Teams, Zoom…) ni los que son en casa, y si ya tienes un traslado a esa hora, manda el traslado.
					</p>
				</div>
				<label class="switch"
					><input type="checkbox" checked={settings.fromCalendar} onchange={(e) => saveSettings({ fromCalendar: e.currentTarget.checked })} /><span></span><span
						class="sr-only">Añadir los eventos con ubicación</span
					></label
				>
			</div>
			{#if settings.fromCalendar}
				<div class="fc-mode">
					<span class="small">Cómo vas, si no dice nada</span>
					<div class="segd light" role="group" aria-label="Modo por defecto">
						{#each MODES as m}
							<button type="button" aria-pressed={settings.eventMode === m.id} onclick={() => saveSettings({ eventMode: m.id })}
								><Icon name={m.icon} size={15} /><span class="ml">{m.label}</span></button
							>
						{/each}
					</div>
					<span class="tiny muted">Para uno concreto, escribe «Coche», «Moto» o «Andando» en una línea de su descripción.</span>
				</div>
			{/if}
		</section>
	{/if}

	{#if data.problem}
		<section class="card note err"><Icon name="warning" size={18} /><span>{data.problem}</span></section>
	{/if}

	{#if data.calendarId && data.legacy > 0}
		<section class="card-accent legacy">
			<div>
				<strong>Tienes {data.legacy} trayectos en el horario base antiguo</strong>
				<p class="small">Los paso a tu calendario como traslados semanales (TRABAJO, UNI…) y dejo de usar el horario local.</p>
			</div>
			<button class="btn btn-dark" onclick={importLegacy} disabled={importing}>{importing ? 'Creando…' : 'Pasarlos al calendario'}</button>
		</section>
	{/if}

	{#if data.calendarId}
		<div class="cols">
			<form class="card-hero new" onsubmit={create} bind:this={formEl} class:editing>
				<div class="nhead">
					<span class="serif nt">{editing ? 'Editar traslado' : 'Nuevo traslado'}</span>
					{#if editing}<button type="button" class="chip" onclick={cancelEdit}>Cancelar</button>{/if}
				</div>
				{#if editing && series}
					<div class="f">
						<span class="lbl">Es un traslado semanal. Qué quieres cambiar</span>
						<div class="segd" role="group" aria-label="Qué cambiar">
							<button type="button" aria-pressed={editing.scope === 'one'} onclick={() => setScope('one')}>Solo el {longDate(editing.trip.date)}</button>
							<button type="button" aria-pressed={editing.scope === 'all'} onclick={() => setScope('all')}>Toda la serie</button>
						</div>
					</div>
				{/if}

				<div class="f">
					<label for="t-title">Nombre</label>
					<input id="t-title" class="dark" bind:value={f.title} required maxlength="80" placeholder="TRABAJO, UNI, Dentista…" />
					<div class="chips">
						{#each ['TRABAJO', 'UNI', 'GYM'] as c}
							<button type="button" class="chip" aria-pressed={f.title === c} onclick={() => (f.title = c)}>{c}</button>
						{/each}
					</div>
				</div>

				<div class="f">
					<label for="t-dest">Destino</label>
					<select id="t-dest" class="dark" bind:value={f.dest}>
						{#each data.places as p}<option value={p.label} translate="no">{p.label}</option>{/each}
						<option value={OTHER}>Otra dirección…</option>
					</select>
					{#if f.dest === OTHER}
						<label class="sr-only" for="t-dest-o">Dirección</label>
						<input id="t-dest-o" class="dark" bind:value={f.destOther} required placeholder="Calle, número, ciudad" />
					{/if}
				</div>

				<div class="f">
					<span class="lbl">La hora que cuenta</span>
					<div class="segd" role="group" aria-label="Qué hora es la fija">
						<button type="button" aria-pressed={f.anchor === 'arrive'} onclick={() => (f.anchor = 'arrive')}>Tengo que llegar a las…</button>
						<button type="button" aria-pressed={f.anchor === 'leave'} onclick={() => (f.anchor = 'leave')}>Salgo a las…</button>
					</div>
					<span class="hint-d">
						{f.anchor === 'arrive' ? 'Te calculo a qué hora salir para llegar a tiempo.' : 'Sin hora de llegada (salir del trabajo a casa): te calculo cuándo llegas.'}
					</span>
				</div>

				<div class="two">
					{#if showDate}
						<div class="f">
							<label for="t-date">{f.repeat ? 'Desde el' : 'Día'}</label>
							<DateField id="t-date" class="dark" bind:value={f.date} required min={todayISO()} />
						</div>
					{/if}
					<div class="f">
						<label for="t-arr">{f.anchor === 'leave' ? 'Salgo a las' : 'Llegar a las'}</label>
						<TimeField id="t-arr" class="dark mono" bind:value={f.arrive} required />
					</div>
					<div class="f">
						<label for="t-end">Hasta (opcional)</label>
						<TimeField id="t-end" class="dark mono" bind:value={f.end} />
					</div>
				</div>

				{#if showRepeatToggle || showWeekdays}
				<div class="f">
					{#if showRepeatToggle}
						<label class="inline"><input type="checkbox" class="check" bind:checked={f.repeat} /> Se repite cada semana</label>
					{:else}
						<span class="lbl">Días que se repite{loadingSeries ? ' (cargando…)' : ''}</span>
					{/if}
					{#if showWeekdays}
						<div class="week">
							{#each DAY_LETTER as l, i}
								<button type="button" aria-pressed={f.weekdays[i]} aria-label={DAY_NAMES[i]} onclick={() => (f.weekdays[i] = !f.weekdays[i])}>{l}</button>
							{/each}
						</div>
						<label for="t-until" class="sub">Hasta (opcional)</label>
						<DateField id="t-until" class="dark" bind:value={f.until} min={f.date} />
					{/if}
				</div>
				{/if}

				<div class="f">
					<span class="lbl">Cómo vas</span>
					<div class="segd" role="group" aria-label="Modo">
						{#each MODES as m}
							<button type="button" aria-pressed={f.mode === m.id} onclick={() => (f.mode = m.id)}><Icon name={m.icon} size={16} /><span class="ml">{m.label}</span></button>
						{/each}
					</div>
				</div>

				{#if f.anchor === 'arrive'}
				<div class="f">
					<span class="lbl">Cuándo salir</span>
					<div class="segd" role="group" aria-label="Salida">
						<button type="button" aria-pressed={f.leadMode === 'auto'} onclick={() => (f.leadMode = 'auto')}>{data.maps ? 'Según Google Maps' : 'Estimación'}</button>
						<button type="button" aria-pressed={f.leadMode === 'fixed'} onclick={() => (f.leadMode = 'fixed')}>Lo digo yo</button>
					</div>
					{#if f.leadMode === 'fixed'}
						<div class="lead">
							<span>Salir</span>
							<input class="dark mono num" type="number" min="1" max="599" bind:value={f.lead} aria-label="Minutos antes" />
							<span>min antes</span>
							<span class="quick">
								{#each [30, 45, 60, 90] as q}
									<button type="button" class="chip" aria-pressed={f.lead === q} onclick={() => (f.lead = q)}>{q < 60 ? `${q}′` : formatDuration(q)}</button>
								{/each}
							</span>
						</div>
					{:else}
						<span class="hint-d">{data.maps ? 'Lo que diga Google Maps para ese día y hora (con el tráfico previsto o el horario del transporte) + tu margen.' : `Se usa la estimación por defecto (${data.defaultMinutes} min) + tu margen.`}</span>
					{/if}
				</div>
				{/if}

				<div class="f">
					<label for="t-from">Sales desde</label>
					<select id="t-from" class="dark" bind:value={f.from}>
						<option value="">Automático (casa o el traslado anterior del día)</option>
						{#each data.places as p}<option value={p.label} translate="no">{p.label}</option>{/each}
						<option value={OTHER}>Otra dirección…</option>
					</select>
					{#if f.from === OTHER}
						<label class="sr-only" for="t-from-o">Dirección de origen</label>
						<input id="t-from-o" class="dark" bind:value={f.fromOther} required placeholder="Calle, número, ciudad" />
					{/if}
				</div>

				<button class="btn btn-accent big" disabled={saving || loadingSeries}>
					{#if editing}
						{saving ? 'Guardando…' : leavePreview ? `Guardar · saldrás a las ${leavePreview}` : 'Guardar cambios'}
					{:else}
						{saving ? 'Añadiendo…' : leavePreview ? `Añadir · saldrás a las ${leavePreview}` : 'Añadir al calendario'}
					{/if}
				</button>
			</form>

			<section class="card upcoming">
				<div class="card-head"><h2 class="card-title">Próximas 3 semanas</h2></div>
				{#each byDate as [date, list] (date)}
					<div class="day">
						<span class="dlabel">{longDate(date)}</span>
						{#each list as t (t.id)}
							<div class="trip" class:being-edited={editing?.trip.id === t.id}>
								<span class="arr mono" title={t.anchor === 'leave' ? 'Hora a la que sales' : 'Hora a la que llegas'}>{t.anchor === 'leave' ? t.leave : t.arrive_time}</span>
								<div class="info">
									<span class="tt">{t.title}{#if t.anchor === 'leave'}<span class="badge out">Salida</span>{/if}{#if t.seriesId && !t.auto}<span class="badge">Semanal</span>{/if}{#if t.auto}<span class="badge cal">Calendario</span>{/if}</span>
									<span class="small muted route"><Icon name={modeIcon(t.mode)} size={14} /> {t.from_label} → {t.to_label}</span>
								</div>
								<div class="leave">
									<a class="tiny muted src" href={t.mapsUrl} title={t.source === 'traffic' ? 'Según Google Maps, con el tráfico previsto para ese día y hora · ver la ruta' : 'Ver la ruta en Google Maps'} target="_blank" rel="noopener noreferrer">
										{t.source === 'fixed' ? 'fijado' : t.source === 'traffic' ? `${t.minutes} min · tráfico previsto` : t.source === 'google' ? `${t.minutes} min según Google` : `${t.minutes} min estimado`}
										<Icon name="external" size={11} />
									</a>
									{#if t.anchor === 'leave'}
										<span class="small">Llegas <strong class="mono">~{t.arrive_time}</strong></span>
									{:else}
										<span class="small">Sal <strong class="mono">{t.leave}</strong></span>
									{/if}
								</div>
								{#if asking === t.id}
									<div class="confirm">
										{#if t.seriesId}
											<button class="btn btn-sm" onclick={() => remove(t, 'one')}>Solo este día</button>
											<button class="btn btn-sm btn-danger" onclick={() => remove(t, 'all')}>Toda la serie</button>
										{:else}
											<button class="btn btn-sm btn-danger" onclick={() => remove(t, 'one')}>Quitar</button>
										{/if}
										<button class="btn btn-sm btn-ghost" onclick={() => (asking = null)}>No</button>
									</div>
								{:else if t.auto}
									<span class="acts auto-note tiny muted" title="Sale de un evento de tu calendario: cámbialo allí">del calendario</span>
								{:else}
									<span class="acts">
										<button class="btn btn-icon btn-ghost" aria-label="Editar {t.title}" title="Editar" onclick={() => startEdit(t)}><Icon name="edit" size={16} /></button>
										<button class="btn btn-icon btn-ghost" aria-label="Quitar {t.title}" title="Quitar" onclick={() => (asking = t.id)}><Icon name="trash" size={16} /></button>
									</span>
								{/if}
							</div>
						{/each}
					</div>
				{:else}
					<p class="muted serif empty">Sin traslados a la vista</p>
				{/each}
			</section>
		</div>
	{/if}
{/if}

<section class="card">
	<div class="card-head">
		<h2 class="card-title">Lugares</h2>
		<button
			class="pill"
			onclick={() => {
				places.push({ label: '', address: '' });
				dirty = true;
			}}><Icon name="plus" size={14} />Lugar</button
		>
	</div>
	<p class="small muted">El primero es tu casa. Si la ubicación de un evento coincide con el nombre de un lugar o aparece en su dirección (p. ej. «Norte» en «Campus Norte, Madrid»), se usa esa dirección para calcular la ruta. Pon direcciones completas, con calle y número: con solo el barrio o el pueblo, Google calcula desde el centro.</p>
	{#if places[0] && !/\d/.test(places[0].address)}
		<p class="small vague"><Icon name="warning" size={14} /> La dirección de «{places[0].label}» parece poco precisa ({places[0].address}). Pon tu calle y número para que los tiempos sean reales.</p>
	{/if}
	<div class="places">
		{#each places as p, i}
			<div class="place">
				<Icon name={i === 0 ? 'home' : 'pin'} size={16} />
				<label class="sr-only" for="pl-{i}">Nombre</label>
				<input id="pl-{i}" class="input name" bind:value={p.label} oninput={() => (dirty = true)} placeholder="Nombre" maxlength="40" />
				<label class="sr-only" for="pa-{i}">Dirección</label>
				<input id="pa-{i}" class="input" bind:value={p.address} oninput={() => (dirty = true)} placeholder="Dirección" maxlength="200" />
				<button
					class="btn btn-icon btn-ghost"
					aria-label="Quitar {p.label}"
					onclick={() => {
						places.splice(i, 1);
						dirty = true;
					}}><Icon name="close" size={16} /></button
				>
			</div>
		{/each}
	</div>
</section>

<section class="card opts">
	<div class="field">
		<label for="margin">Margen al llegar</label>
		<div class="unit"><input id="margin" class="input mono" type="number" min="0" max="120" bind:value={settings.margin} oninput={() => (dirty = true)} /><span>min</span></div>
	</div>
	<div class="field">
		<label for="defm">Estimación sin tráfico</label>
		<div class="unit"><input id="defm" class="input mono" type="number" min="1" max="300" bind:value={settings.defaultMinutes} oninput={() => (dirty = true)} /><span>min</span></div>
	</div>
	<div class="field">
		<label class="inline"><input type="checkbox" class="check" bind:checked={settings.notify} onchange={() => (dirty = true)} disabled={!data.ha} /> Avisarme antes de salir</label>
		<div class="unit">
			<input class="input mono" type="number" min="1" max="120" bind:value={settings.notifyBefore} oninput={() => (dirty = true)} disabled={!settings.notify || !data.ha} aria-label="Minutos de antelación del aviso" />
			<span>min antes{data.ha ? '' : ' · configura un canal en Ajustes › Avisos'}</span>
		</div>
	</div>
	<button class="btn btn-dark" disabled={!dirty} onclick={() => saveSettings()}>Guardar</button>
</section>

<style>
	.vague {
		display: flex;
		gap: 8px;
		align-items: center;
		margin: 0;
		color: var(--danger-ink);
	}
	.src {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		text-decoration: none;
		white-space: nowrap;
	}
	.src:hover {
		color: var(--ink);
		text-decoration: underline;
	}
	.note {
		display: flex;
		gap: 10px;
		align-items: center;
	}
	.note.err {
		color: var(--danger-ink);
	}
	.cal {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		align-items: flex-end;
	}
	.grow {
		flex: 1 1 260px;
	}
	.hint {
		flex: 2 1 320px;
		margin: 0;
		line-height: 1.5;
	}
	.legacy {
		display: flex;
		flex-wrap: wrap;
		gap: 16px;
		align-items: center;
		justify-content: space-between;
	}
	.legacy p {
		margin: 4px 0 0;
	}
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: 20px;
		align-items: flex-start;
	}
	.new {
		flex: 1 1 380px;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 24px;
	}
	.nt {
		font-size: 32px;
		line-height: 1;
	}
	.nhead {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
	}
	.new.editing {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.acts {
		display: inline-flex;
	}
	.trip.being-edited {
		background: var(--chip);
		border-radius: 12px;
		padding-inline: 8px;
	}
	.f {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
		flex: 1;
	}
	.f label,
	.lbl,
	.sub {
		font-size: 12px;
		color: var(--hero-muted);
	}
	.f .inline {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px;
		color: var(--hero-ink);
	}
	/* :global para los campos de fecha y hora (DateField, TimeField), que son otro componente */
	.dark,
	:global(input.dark.fmt-field) {
		height: 46px;
		border: 1px solid var(--hero-line);
		border-radius: 12px;
		padding: 0 12px;
		font-size: 14px;
		color: #fff;
		background: #1e1f24;
		color-scheme: dark;
		width: 100%;
		min-width: 0;
	}
	.dark:focus,
	:global(input.dark.fmt-field:focus) {
		outline: none;
		border-color: var(--accent);
	}
	.two {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}
	.two .f {
		flex: 1 1 120px;
	}
	.chips,
	.quick {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.chip {
		border: 1px solid var(--hero-line);
		background: transparent;
		color: var(--hero-ink);
		border-radius: 999px;
		padding: 6px 12px;
		font-size: 12px;
	}
	.chip[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
		border-color: transparent;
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
	.segd {
		display: flex;
		gap: 4px;
		background: var(--hero-chip);
		border-radius: 12px;
		padding: 4px;
	}
	.segd button {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		border: 0;
		border-radius: 9px;
		padding: 10px 6px;
		font-size: 13px;
		background: transparent;
		color: var(--hero-ink);
	}
	.segd button[aria-pressed='true'] {
		background: var(--accent);
		color: var(--on-accent);
		font-weight: 600;
	}
	.lead {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
		font-size: 14px;
	}
	.num {
		width: 80px;
	}
	.hint-d {
		font-size: 12px;
		color: var(--hero-muted);
	}
	.big {
		height: 52px;
		border-radius: 16px;
		font-size: 15px;
	}
	.upcoming {
		flex: 1 1 420px;
		min-width: 0;
	}
	.day + .day {
		margin-top: 14px;
	}
	.dlabel {
		display: block;
		font-size: 12px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		margin-bottom: 6px;
	}
	.trip {
		display: flex;
		align-items: center;
		gap: 12px;
		flex-wrap: wrap;
		padding: 10px 0;
		border-bottom: 1px solid var(--line-soft);
	}
	.arr {
		background: var(--ink);
		color: var(--bg);
		border-radius: 8px;
		padding: 4px 8px;
		font-size: 13px;
		font-weight: 600;
	}
	.info {
		flex: 1 1 160px;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.tt {
		font-weight: 600;
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.tt .badge {
		font-size: 11px;
		padding: 2px 8px;
		margin-left: 6px;
	}
	.tt .badge.cal {
		background: var(--chip);
		color: var(--muted);
	}
	.auto-note {
		white-space: nowrap;
		padding: 0 6px;
	}
	.fromcal .fc-row {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 16px;
	}
	.fromcal p {
		margin: 6px 0 0;
	}
	.fc-mode {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 14px;
	}
	.segd.light {
		background: var(--chip);
		max-width: 520px;
	}
	.segd.light button {
		color: var(--ink);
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
	.tt .badge.out {
		background: var(--accent);
		color: var(--on-accent);
	}
	.route {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.leave {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
	}
	.leave strong {
		font-size: 15px;
	}
	.confirm {
		display: flex;
		gap: 6px;
		flex-basis: 100%;
		justify-content: flex-end;
	}
	.empty {
		font-size: 26px;
		margin: 8px 0;
	}
	.places {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 12px;
	}
	.place {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--muted);
	}
	.place .name {
		max-width: 180px;
		font-weight: 600;
		color: var(--ink);
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: 24px;
		align-items: flex-end;
	}
	.opts .field {
		flex: 1 1 180px;
	}
	.opts .inline {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px !important;
		color: var(--ink) !important;
	}
	.unit {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		color: var(--muted);
	}
	.unit .input {
		width: 84px;
	}
	@media (max-width: 720px) {
		.ml {
			display: none;
		}
		.place {
			flex-wrap: wrap;
		}
		.place .name {
			max-width: none;
			flex: 1;
		}
		.place .input:not(.name) {
			flex-basis: 100%;
			order: 3;
		}
	}
</style>
