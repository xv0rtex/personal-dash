<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	// Organizar los próximos días hablando: que te llame TARS (ya o a una hora) o hablar desde aquí
	import Icon from './Icon.svelte';
	import DateField from './DateField.svelte';
	import TimeField from './TimeField.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { addDays, longDate, localParts, minutesToHHMM, todayISO } from '#lib/time.ts';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let busy = $state<'' | 'now' | 'later'>('');
	let later = $state(false);
	let date = $state('');
	let time = $state('');
	// Dentro del diálogo: un aviso de los de abajo quedaría detrás del fondo
	let message = $state('');

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			// De entrada, dentro de una hora en punto; por la noche, mañana por la tarde
			const p = localParts();
			const tomorrow = p.hour >= 21;
			later = false;
			message = '';
			date = tomorrow ? addDays(todayISO(), 1) : todayISO();
			time = tomorrow ? '19:00' : minutesToHHMM(Math.max(9, p.hour + 1) * 60);
			dialog.showModal();
		} else if (!open && dialog.open) dialog.close();
	});

	async function callNow() {
		busy = 'now';
		message = '';
		try {
			await api('/api/calls', { body: { plan: true } });
			ui.toast('Te estoy llamando');
			open = false;
		} catch (e) {
			message = e instanceof Error ? e.message : String(e);
		} finally {
			busy = '';
		}
	}

	async function schedule(e: SubmitEvent) {
		e.preventDefault();
		busy = 'later';
		message = '';
		try {
			await api('/api/calls', { body: { plan: true, date, time } });
			ui.toast(`Te llamo el ${longDate(date)} a las ${time}`);
			open = false;
		} catch (err) {
			message = err instanceof Error ? err.message : String(err);
		} finally {
			busy = '';
		}
	}
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} aria-labelledby="plan-title">
	<div class="in">
		<header>
			<h2 id="plan-title" class="serif">Organizar los días</h2>
			<button type="button" class="btn btn-icon btn-soft" onclick={() => (open = false)} aria-label="Cerrar"><Icon name="close" size={16} /></button>
		</header>
		<p class="muted">TARS mira tu calendario, te propone qué días hacer gym y lo que te falte, y apunta lo que acordéis.</p>

		<button class="opt main" onclick={callNow} disabled={!!busy}>
			<span class="ic"><Icon name="phone" size={18} /></span>
			<span class="tx"><b>{busy === 'now' ? 'Llamando…' : 'Llámame ahora'}</b><span>A tu móvil</span></span>
		</button>
		<a class="opt" href="/llamada?plan=1">
			<span class="ic"><Icon name="mic" size={18} /></span>
			<span class="tx"><b>Hablar desde aquí</b><span>Con el micro de este dispositivo</span></span>
		</a>
		<div class="opt-box" class:open={later}>
			<button class="opt" onclick={() => (later = !later)} aria-expanded={later} aria-controls="plan-later">
				<span class="ic"><Icon name="clock" size={18} /></span>
				<span class="tx"><b>Llámame a otra hora</b><span>Eliges el día y la hora</span></span>
			</button>
			{#if later}
				<form id="plan-later" onsubmit={schedule}>
					<div class="field"><label for="plan-date">Día</label><DateField id="plan-date" class="input" bind:value={date} required /></div>
					<div class="field"><label for="plan-time">Hora</label><TimeField id="plan-time" class="input mono" bind:value={time} required /></div>
					<button class="btn btn-dark" disabled={!!busy}>{busy === 'later' ? 'Guardando…' : 'Programar'}</button>
				</form>
			{/if}
		</div>

		{#if message}<p class="bad" role="alert">{message}</p>{/if}
		<p class="tip muted">Si le llamas tú por teléfono, pulsa el <kbd class="mono">9</kbd> durante la llamada.</p>
	</div>
</dialog>

<style>
	dialog {
		border: 0;
		padding: 0;
		border-radius: var(--radius-xl);
		background: var(--card);
		color: var(--ink);
		width: min(460px, calc(100vw - 24px));
		max-height: calc(100dvh - 24px);
		box-shadow: var(--shadow-pop);
	}
	dialog::backdrop {
		background: rgb(14 15 18 / 0.35);
		backdrop-filter: blur(3px);
	}
	.in {
		padding: 24px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		margin: 0;
		font-size: 34px;
		line-height: 1;
	}
	p {
		margin: 0 0 6px;
		font-size: 14px;
		line-height: 1.5;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 14px;
		width: 100%;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: 18px;
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.opt:hover {
		background: var(--chip);
	}
	.opt:disabled {
		cursor: default;
		opacity: 0.6;
	}
	.opt.main {
		background: var(--hero);
		border-color: var(--hero);
		color: var(--hero-ink);
	}
	.ic {
		display: grid;
		place-items: center;
		width: 38px;
		height: 38px;
		border-radius: 12px;
		background: var(--chip);
		flex-shrink: 0;
	}
	.main .ic {
		background: var(--accent);
		color: #15161a;
	}
	.tx {
		display: flex;
		flex-direction: column;
		gap: 1px;
		font-size: 13px;
		line-height: 1.35;
	}
	.tx b {
		font-size: 15px;
		font-weight: 600;
	}
	.tx span {
		opacity: 0.7;
	}
	.opt-box.open {
		border: 1px solid var(--line);
		border-radius: 18px;
	}
	.opt-box.open .opt {
		border-color: transparent;
	}
	form {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
		padding: 4px 14px 14px;
	}
	form .btn {
		grid-column: 1 / -1;
		justify-content: center;
	}
	.tip {
		margin: 6px 0 0;
		font-size: 13px;
	}
	.bad {
		margin: 4px 0 0;
		color: var(--danger);
	}
	kbd {
		padding: 1px 7px;
		border-radius: 6px;
		background: var(--chip);
		color: var(--ink);
		font-size: 12px;
	}
	@media (max-width: 520px) {
		dialog {
			margin: auto auto 0;
			width: 100%;
			max-width: 100%;
			border-radius: var(--radius-xl) var(--radius-xl) 0 0;
			padding-bottom: env(safe-area-inset-bottom);
		}
	}
</style>
