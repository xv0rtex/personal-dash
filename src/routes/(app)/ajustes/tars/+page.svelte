<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import TimeField from '#lib/components/TimeField.svelte';
	import { api } from '#lib/api.ts';
	import { addDays, localParts, localToDate } from '#lib/time.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();

	const LEVELS = [
		{ id: 'off', name: 'Apagado', desc: 'No te escribe por su cuenta.' },
		{ id: 'calm', name: 'Tranquilo', desc: 'El día por la mañana y, si hay algo claro, una propuesta al día.' },
		{ id: 'normal', name: 'Normal', desc: 'Mañana, hasta dos propuestas cuando vea buen momento y el cierre del día.' },
		{ id: 'pushy', name: 'Insistente', desc: 'Hasta cuatro propuestas al día, y con menos motivo.' }
	];
	const ASKS = [
		{ id: 'no', name: 'No pregunta', desc: 'Solo habla de tus cosas si las sacas tú.' },
		{ id: 'seguir', name: 'Por lo que le cuentas', desc: 'Si le dices que tienes un examen, luego te pregunta qué tal.' },
		{ id: 'conocer', name: 'También para conocerte', desc: 'Además, una pregunta suya cada tres días como mucho.' }
	];
	const BRAINS = [
		{ id: 'auto', name: 'Automática', desc: 'Haiku para lo de cada día y Sonnet cuando le pides planificar, comparar o decidir. Si vas justo de suscripción, solo Haiku.' },
		{ id: 'rapida', name: 'Siempre la rápida', desc: 'Haiku para todo. Lo que menos gasta.' },
		{ id: 'lista', name: 'Siempre la lista', desc: 'Sonnet para todo. Tarda más y gasta unas 20 veces más.' }
	];
	const THINKS = [4, 8, 15];
	let s = $state({ level: 'normal', morning: true, morningTime: '08:00', eveningTime: '21:30', ask: 'conocer', askTime: '19:00' });
	$effect(() => {
		const { level, morning, morningTime, eveningTime, ask, askTime } = data.settings;
		s = { level, morning, morningTime, eveningTime, ask, askTime };
	});

	async function save(patch: Record<string, unknown>, msg = 'Guardado') {
		try {
			await api('/api/tars', { method: 'PUT', body: patch });
			ui.toast(msg);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	const pause = (days: number) => save({ pausedUntil: localToDate(addDays(localParts().date, days), '00:00').getTime() }, 'En pausa');
	async function unmute(key: string) {
		try {
			await api('/api/tars', { method: 'DELETE', body: { key } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}
	const TRIES = [
		{ id: 'manana', name: 'El día' },
		{ id: 'propuesta', name: 'Una propuesta' },
		{ id: 'noche', name: 'El cierre del día' },
		{ id: 'charla', name: 'Una pregunta' }
	];
	let trying = $state('');
	let tried = $state<{ title: string | null; body: string | null } | null>(null);
	async function tryNow(what: string) {
		trying = what;
		tried = null;
		try {
			tried = await api<{ title: string | null; body: string | null }>('/api/tars/probar', { body: { what } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		} finally {
			trying = '';
		}
	}
	const day = (t: number) => new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).format(t);
	const ANSWER: Record<string, string> = { voy: 'Voy', reserva: 'Hueco reservado', hecho: 'Hecho', luego: 'Luego', no: 'Hoy no', deja: 'Silenciado', otras: 'Otras horas', visto: 'Informado', contado: 'Se lo contaste', vale: 'Vale', deshecho: 'Deshecho' };
</script>

<svelte:head><title>TARS · Ajustes</title></svelte:head>

<div class="page-head">
	<div>
		<h1>TARS</h1>
		<p>Cuánto te escribe por su cuenta. Mira tus proyectos, entregas, hábitos, patrones y huecos libres, y elige cuándo proponerte algo y qué. Aprende de lo que contestas: si pasas de un tipo de propuesta, insiste menos.</p>
	</div>
</div>

<section class="card">
	<h2 class="card-title">Iniciativa</h2>
	{#if !data.canNotify}<p class="small muted">Aún no tiene por dónde escribirte: activa un canal en <a href="/ajustes/avisos">Avisos</a>.</p>{/if}
	<div class="levels" role="radiogroup" aria-label="Iniciativa">
		{#each LEVELS as l (l.id)}
			<button class="lv" class:on={s.level === l.id} role="radio" aria-checked={s.level === l.id} onclick={() => save({ level: l.id })}>
				<span class="lv-name">{l.name}</span>
				<span class="small muted">{l.desc}</span>
			</button>
		{/each}
	</div>
	<label class="switch">
		<input type="checkbox" class="check" checked={data.settings.acts} onchange={(e) => save({ acts: e.currentTarget.checked })} />
		<span>
			<span class="lv-name">Que haga él lo pequeño</span>
			<span class="small muted">Mover un recordatorio atrasado o apuntarte algo que se te puede pasar. Dos cosas al día como mucho; te lo cuenta y lo deshaces con un botón. Para el calendario, escribir a otros, gastar dinero o borrar, pregunta siempre.</span>
		</span>
	</label>
	<div class="row">
		{#if data.settings.pausedUntil}
			<span class="small">En pausa hasta el <span class="mono">{day(data.settings.pausedUntil)}</span></span>
			<button class="btn btn-dark btn-sm" onclick={() => save({ pausedUntil: null }, 'TARS vuelve a escribirte')}><Icon name="play" size={14} />Reanudar</button>
		{:else if s.level !== 'off'}
			<span class="small muted">Pausar</span>
			<button class="btn btn-soft btn-sm" onclick={() => pause(1)}>Hasta mañana</button>
			<button class="btn btn-soft btn-sm" onclick={() => pause(7)}>Una semana</button>
		{/if}
	</div>
</section>

<section class="card">
	<h2 class="card-title">Cabeza</h2>
	<p class="small muted">Con qué modelo contesta en la web y en Telegram. Lo que gasta lo ves en <a href="/ajustes/consumo">Consumo</a>.</p>
	<div class="levels" role="radiogroup" aria-label="Cabeza">
		{#each BRAINS as b (b.id)}
			<button class="lv" class:on={data.settings.brain === b.id} role="radio" aria-checked={data.settings.brain === b.id} onclick={() => save({ brain: b.id })}>
				<span class="lv-name">{b.name}</span>
				<span class="small muted">{b.desc}</span>
			</button>
		{/each}
	</div>
	<div class="row">
		<span class="small" id="thinks">Por su cuenta, usa Claude como mucho</span>
		<div class="seg" role="group" aria-labelledby="thinks">
			{#each THINKS as n (n)}
				<button aria-pressed={data.settings.thinks === n} onclick={() => save({ thinks: n })}>{n} veces</button>
			{/each}
		</div>
		<span class="small muted">al día. Hoy lleva {data.thought}.</span>
	</div>
</section>

<section class="card">
	<h2 class="card-title">Probar ahora</h2>
	<p class="small muted">Te escribe al momento, con tus datos de verdad y los mismos botones. Los de su hora te llegan igual.</p>
	<div class="row">
		{#each TRIES as t (t.id)}
			<button class="btn btn-soft btn-sm" onclick={() => tryNow(t.id)} disabled={!!trying || !data.canNotify}>{trying === t.id ? 'Escribiendo…' : t.name}</button>
		{/each}
	</div>
	{#if tried}
		<div class="tried" aria-live="polite">
			{#if tried.title}
				<span class="tiny muted">Enviado</span>
				<b translate="no">{tried.title}</b>
				<p class="small" translate="no">{tried.body}</p>
			{:else}
				<p class="small muted">Ahora mismo no encuentra nada que decirte.</p>
			{/if}
		</div>
	{/if}
</section>

{#if s.level !== 'off'}
	<section class="card">
		<h2 class="card-title">Mañana y noche</h2>
		<div class="times">
			<label class="inline"><input type="checkbox" class="check" bind:checked={s.morning} onchange={() => save({ morning: s.morning })} /> Mandarme el día por la mañana</label>
			<div class="field">
				<label for="tm">A las</label>
				<TimeField id="tm" class="input mono" bind:value={s.morningTime} onchange={() => save({ morningTime: s.morningTime })} disabled={!s.morning} />
			</div>
			{#if s.level !== 'calm'}
				<div class="field">
					<label for="te">Cierre del día</label>
					<TimeField id="te" class="input mono" bind:value={s.eveningTime} onchange={() => save({ eveningTime: s.eveningTime })} />
				</div>
			{/if}
		</div>
		<p class="small muted">Si ese día tienes la llamada de buenos días, no te lo repite por escrito.</p>
	</section>
{/if}

{#if s.level !== 'off'}
	<section class="card">
		<h2 class="card-title">Interés por ti</h2>
		<p class="small muted">Una pregunta al día como mucho, y ninguna en mitad de un evento. Si no contestas a tres seguidas, descansa una semana. No pregunta por salud, dinero ni pareja.</p>
		<div class="levels" role="radiogroup" aria-label="Interés por ti">
			{#each ASKS as a (a.id)}
				<button class="lv" class:on={s.ask === a.id} role="radio" aria-checked={s.ask === a.id} onclick={() => save({ ask: a.id })}>
					<span class="lv-name">{a.name}</span>
					<span class="small muted">{a.desc}</span>
				</button>
			{/each}
		</div>
		<div class="times">
			{#if s.ask !== 'no'}
				<div class="field">
					<label for="ta">A partir de las</label>
					<TimeField id="ta" class="input mono" bind:value={s.askTime} onchange={() => save({ askTime: s.askTime })} />
				</div>
			{/if}
			<a class="small see" href="/ajustes/memoria">Ver y borrar lo que recuerda</a>
		</div>
	</section>
{/if}

{#if data.mutes.length}
	<section class="card">
		<h2 class="card-title">Temas silenciados</h2>
		<ul class="plain list">
			{#each data.mutes as m (m.key)}
				<li>
					<span translate="no">{m.label}</span>
					<span class="tiny muted mono">{day(m.until)}</span>
					<button class="btn btn-soft btn-sm" onclick={() => unmute(m.key)}>Volver a sacarlo</button>
				</li>
			{/each}
		</ul>
	</section>
{/if}

<section class="card">
	<h2 class="card-title">Lo último que te ha propuesto</h2>
	{#if !data.log.length}
		<p class="small muted">Todavía nada. La primera propuesta llega cuando encuentre algo que merezca la pena.</p>
	{:else}
		<ul class="plain list">
			{#each data.log as n (n.id)}
				<li>
					<span translate="no">{n.title}</span>
					<span class="tiny muted mono">{day(n.created_at)}</span>
					<span class="tiny muted">{n.kind === 'logro' ? 'Logro' : n.kind === 'acto' && !n.answer ? 'Hecho por TARS' : (ANSWER[n.answer] ?? 'Sin contestar')}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	section {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.card-title,
	p {
		margin: 0;
	}
	.levels {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
		gap: 10px;
	}
	.lv {
		display: flex;
		flex-direction: column;
		gap: 6px;
		text-align: left;
		background: transparent;
		color: var(--ink);
		border: 1px solid var(--line);
		border-radius: 20px;
		padding: 16px;
		line-height: 1.45;
		transition: border-color 0.15s;
	}
	.lv.on {
		border-color: var(--ink);
	}
	.lv-name {
		font-weight: 600;
	}
	.row,
	.times {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px;
	}
	.times {
		align-items: end;
		gap: 12px 20px;
	}
	.times .field {
		width: 120px;
	}
	.times .inline {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 14px;
		padding-bottom: 12px;
	}
	.switch {
		display: flex;
		align-items: flex-start;
		gap: 12px;
		line-height: 1.45;
	}
	.switch > span {
		display: grid;
		gap: 4px;
		max-width: 64ch;
	}
	.see {
		padding-bottom: 12px;
	}
	.tried {
		display: grid;
		gap: 4px;
		border: 1px solid var(--line);
		border-radius: 20px;
		padding: 16px;
		line-height: 1.5;
	}
	.tried p {
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.list li {
		flex-wrap: wrap;
		display: flex;
		align-items: center;
		gap: 6px 14px;
		padding: 10px 0;
		border-top: 1px solid var(--line);
	}
	.list li:first-child {
		border-top: 0;
	}
	.list li > :first-child {
		flex: 1 1 180px;
		min-width: 0;
		overflow-wrap: anywhere;
	}
</style>
