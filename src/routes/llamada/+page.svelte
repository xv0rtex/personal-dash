<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import { onDestroy } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { VoiceCall, type CallState, type Caption } from '#lib/call.ts';
	import { ui } from '#lib/ui.svelte.ts';

	let { data } = $props();

	const read = (k: string) => {
		try {
			return localStorage.getItem(k) ?? '';
		} catch {
			return '';
		}
	};
	const write = (k: string, v: string) => {
		try {
			localStorage.setItem(k, v);
		} catch {
			/* sin almacenamiento */
		}
	};

	let call: VoiceCall | null = null;
	let phase = $state<CallState>('idle');
	let detail = $state('');
	let captions = $state<Caption[]>([]);
	let mic = $state(0);
	let out = $state(0);
	let muted = $state(false);
	let model = $state('');
	let turnMode = $state(false);
	// Por turnos, el círculo hace de # (enviar ya) mientras hablas y de * (cortarle) mientras habla o piensa
	const tapAction = $derived(turnMode ? (phase === 'hearing' ? 'send' : phase === 'speaking' || phase === 'thinking' ? 'cut' : null) : null);
	function tapOrb() {
		const r = call?.tap();
		if (r === 'cut') ui.toast('Cortado');
	}
	const MODELS = [
		{ key: '1', name: 'Haiku', hint: 'Rápido' },
		{ key: '2', name: 'Sonnet', hint: 'Equilibrado' },
		{ key: '3', name: 'Opus', hint: 'El más listo, más lento' }
	] as const;
	function pickModel(key: '1' | '2' | '3') {
		const m = MODELS.find((x) => x.key === key)!;
		if (!call || model === m.name) return;
		model = m.name;
		call.pressKey(key);
	}
	/** Organizar los próximos días: lo mismo que pulsar el 9 en el teléfono */
	let planning = $state(false);
	function plan() {
		if (!call || planning) return;
		planning = true;
		call.pressKey('9');
	}
	function modelKey(e: KeyboardEvent) {
		if (!call || typing || e.metaKey || e.ctrlKey || e.altKey) return;
		if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
		if (e.key === '1' || e.key === '2' || e.key === '3') pickModel(e.key);
		if (e.key === '9') plan();
		// Espacio: lo mismo que tocar el círculo (enviar ya / cortarle)
		if (e.key === ' ' && turnMode && !(e.target instanceof HTMLButtonElement)) {
			e.preventDefault();
			tapOrb();
		}
	}
	let typing = $state(false);
	let draft = $state('');
	let started = $state(0);
	let elapsed = $state(0);
	let endReason = $state('');
	let lastLatency = $state<number | null>(null);
	let showCaptions = $state(read('vida.call.captions') !== '0');
	let timer: ReturnType<typeof setInterval> | null = null;

	const reasonText = $derived(endReason ? endReason[0].toUpperCase() + endReason.slice(1) + (/[.!?)]$/.test(endReason) ? '' : '.') : '');
	const inCall = $derived(phase !== 'idle' && phase !== 'ended');
	const clock = $derived(`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`);
	const label = $derived(
		phase === 'ringing'
			? 'Llamando…'
			: phase === 'hearing'
				? 'Te escucho'
				: phase === 'thinking'
					? detail || 'Pensando…'
					: phase === 'speaking'
						? 'Hablando'
						: phase === 'listening'
							? muted
								? 'Micro silenciado'
								: 'Te escucho cuando quieras'
							: ''
	);
	// Lo último que has dicho y, debajo, lo que te está contestando a eso
	const userIdx = $derived(captions.findLastIndex((c) => c.role === 'user'));
	const lastUser = $derived(userIdx >= 0 ? captions[userIdx] : undefined);
	const lastAssistant = $derived(captions.slice(userIdx + 1).findLast((c) => c.role === 'assistant'));

	async function startCall() {
		captions = [];
		endReason = '';
		lastLatency = null;
		muted = false;
		planning = false;
		elapsed = 0;
		started = Date.now();
		timer = setInterval(() => (elapsed = Math.floor((Date.now() - started) / 1000)), 500);
		call = new VoiceCall({
			state: (s, d) => {
				phase = s;
				detail = d ?? '';
			},
			captions: (c) => (captions = c),
			voices: () => {},
			model: (name) => {
				model = name;
				// Vienes de «Organizar los días»: en cuanto conecta, a ello
				if (data.plan) plan();
			},
			turns: (on) => (turnMode = on),
			metrics: (m) => (lastLatency = m.audio ?? null),
			error: (msg) => ui.toast(msg, 'error'),
			ended: (reason) => {
				endReason = reason;
				if (timer) clearInterval(timer);
				timer = null;
				call = null;
			},
			level: (m, o) => {
				mic = m;
				out = o;
			}
		});
		phase = 'ringing';
		await call.start();
	}

	function hangup() {
		call?.hangup();
	}

	function toggleMute() {
		muted = !muted;
		call?.setMuted(muted);
	}

	function sendTyped(e: SubmitEvent) {
		e.preventDefault();
		call?.say(draft.trim());
		draft = '';
		typing = false;
	}

	function toggleCaptions() {
		showCaptions = !showCaptions;
		write('vida.call.captions', showCaptions ? '1' : '0');
	}

	onDestroy(() => {
		call?.hangup();
		if (timer) clearInterval(timer);
	});
</script>

<svelte:head>
	<title>Llamada · dash.</title>
	<meta name="theme-color" content="#0b0c0f" />
</svelte:head>

<svelte:window onkeydown={modelKey} />

<div class="screen" class:live={inCall} data-state={phase} style="--mic: {mic}; --out: {out}">
	<div class="glow" aria-hidden="true"></div>

	<header>
		<a class="back" href="/" aria-label="Volver al dashboard" onclick={(e) => inCall && !confirm('¿Colgar y volver?') && e.preventDefault()}>
			<Icon name="back" size={18} />
		</a>
		{#if inCall && lastLatency !== null}
			<span class="lat mono" title="Desde que acabas de hablar hasta que empieza a sonar la respuesta">{(lastLatency / 1000).toFixed(1).replace('.', ',')} s</span>
		{/if}
	</header>

	<section class="who">
		<span class="name serif">Claude</span>
		<span class="status">
			{#if phase === 'idle'}
				Tu asistente, por voz
			{:else if phase === 'ended'}
				Llamada terminada · {clock}
			{:else}
				{#if phase !== 'ringing'}<span class="mono">{clock}</span><span class="sep">·</span>{/if}{label}
			{/if}
		</span>
		{#if inCall && model}
			<div class="models" role="group" aria-label="Modelo de Claude">
				{#each MODELS as m (m.key)}
					<button aria-pressed={model === m.name} onclick={() => pickModel(m.key)} title="{m.hint} · tecla {m.key}">{m.name}</button>
				{/each}
			</div>
			{#if !planning}<button class="plan" onclick={plan} title="Tecla 9"><Icon name="calendar" size={14} />Organizar los próximos días</button>{/if}
		{/if}
	</section>

	<button
		class="orb-wrap"
		class:tappable={!!tapAction}
		onclick={tapOrb}
		disabled={!tapAction}
		aria-label={tapAction === 'send' ? 'Enviar ya lo que has dicho' : tapAction === 'cut' ? 'Cortar a Claude' : 'Claude'}
	>
		<div class="ring r1"></div>
		<div class="ring r2"></div>
		<div class="orb">
			<span class="core"></span>
		</div>
		{#if tapAction}<span class="tap-hint">{tapAction === 'send' ? 'Toca para enviar ya' : 'Toca para cortarle'}</span>{/if}
	</button>

	<section class="captions" class:hidden={!showCaptions || !inCall} aria-live="polite">
		{#if lastUser}<p class="u" translate="no">{lastUser.text}</p>{/if}
		{#if lastAssistant}<p class="a" translate="no">{lastAssistant.text}</p>{/if}
	</section>

	{#if phase === 'idle' || phase === 'ended'}
		<footer class="pre">
			{#if !data.configured}
				<p class="note">Falta configurar el servidor de voz: pon <code>VOICE_URL</code> y <code>VOICE_SECRET</code> en el .env del dashboard.</p>
			{:else}
				{#if phase === 'ended' && endReason}<p class="note">{reasonText}</p>{/if}
				<button class="call" onclick={startCall} aria-label="Llamar a Claude">
					<Icon name="phone" size={28} stroke={2} />
				</button>
				<span class="call-lbl">{phase === 'ended' ? 'Volver a llamar' : data.plan ? 'Llamar para organizar los días' : 'Llamar'}</span>
			{/if}
		</footer>
	{:else}
		<footer class="controls">
			{#if typing}
				<form class="type" onsubmit={sendTyped}>
					<!-- svelte-ignore a11y_autofocus -->
					<input bind:value={draft} placeholder="Escríbele algo…" autofocus aria-label="Mensaje escrito" />
					<button class="ctl small" aria-label="Enviar"><Icon name="send" size={18} /></button>
				</form>
			{/if}
			<div class="row">
				<button class="ctl" class:on={muted} onclick={toggleMute} aria-pressed={muted} aria-label={muted ? 'Activar micro' : 'Silenciar micro'}>
					<Icon name={muted ? 'micOff' : 'mic'} size={24} />
					<span>{muted ? 'Silenciado' : 'Silenciar'}</span>
				</button>
				<button class="ctl" class:on={typing} onclick={() => (typing = !typing)} aria-pressed={typing} aria-label="Escribir">
					<Icon name="keyboard" size={24} />
					<span>Escribir</span>
				</button>
				<button class="ctl" class:on={!showCaptions} onclick={toggleCaptions} aria-pressed={!showCaptions} aria-label="Subtítulos">
					<Icon name="news" size={22} />
					<span>{showCaptions ? 'Subtítulos' : 'Sin texto'}</span>
				</button>
			</div>
			<button class="hang" onclick={hangup} aria-label="Colgar">
				<Icon name="phone" size={30} stroke={2} />
			</button>
		</footer>
	{/if}
</div>

<style>
	:global(body:has(.screen)) {
		background: #0b0c0f;
		overscroll-behavior: none;
	}
	.screen {
		--accent-glow: color-mix(in srgb, var(--accent) 55%, transparent);
		position: fixed;
		inset: 0;
		display: grid;
		grid-template-rows: auto auto minmax(0, 1fr) auto auto;
		justify-items: center;
		padding: calc(14px + env(safe-area-inset-top)) 20px calc(26px + env(safe-area-inset-bottom));
		background: radial-gradient(120% 80% at 50% 0%, #1b1d23 0%, #0b0c0f 60%);
		color: #f3f2ee;
		overflow: hidden;
		user-select: none;
		-webkit-user-select: none;
	}
	.glow {
		position: absolute;
		left: 50%;
		top: 46%;
		width: 140vmin;
		height: 140vmin;
		transform: translate(-50%, -50%) scale(calc(0.55 + var(--out) * 0.25));
		background: radial-gradient(circle, var(--accent-glow) 0%, transparent 55%);
		opacity: 0;
		transition:
			opacity 0.6s ease,
			transform 0.12s linear;
		pointer-events: none;
	}
	.screen[data-state='speaking'] .glow {
		opacity: 0.35;
	}
	header {
		width: 100%;
		max-width: 520px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		z-index: 1;
		height: 44px;
	}
	.back {
		width: 44px;
		height: 44px;
		border-radius: 14px;
		display: grid;
		place-items: center;
		color: #b9b8b2;
		background: rgb(255 255 255 / 0.06);
	}
	.lat {
		font-size: 12px;
		color: #8a8983;
		background: rgb(255 255 255 / 0.06);
		padding: 5px 10px;
		border-radius: 99px;
	}
	.who {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		margin-top: 4vh;
		z-index: 1;
	}
	.name {
		font-size: clamp(54px, 13vw, 76px);
		line-height: 1;
		letter-spacing: -0.01em;
	}
	.status {
		font-size: 15px;
		color: #a3a29c;
		min-height: 22px;
		text-align: center;
	}
	.models {
		display: inline-flex;
		gap: 2px;
		margin-top: 10px;
		padding: 3px;
		border-radius: 99px;
		background: rgb(255 255 255 / 0.06);
		border: 1px solid rgb(255 255 255 / 0.08);
	}
	.models button {
		border: 0;
		background: none;
		color: #b9b8b2;
		font: inherit;
		font-size: 12.5px;
		padding: 5px 12px;
		border-radius: 99px;
		cursor: pointer;
	}
	.models button:focus {
		outline: none;
	}
	.models button:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 1px;
	}
	.models button:hover {
		color: #fff;
	}
	.models button[aria-pressed='true'] {
		background: var(--accent);
		color: #15161a;
		font-weight: 600;
	}
	.plan {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		margin-top: 4px;
		border: 0;
		background: none;
		color: #b9b8b2;
		font: inherit;
		font-size: 13px;
		padding: 8px 12px;
		border-radius: 99px;
		cursor: pointer;
	}
	.plan:hover {
		color: #fff;
		background: rgb(255 255 255 / 0.06);
	}
	.status .mono {
		color: #d9d8d2;
	}
	.sep {
		margin: 0 7px;
		opacity: 0.6;
	}

	/* ---- Orbe -------------------------------------------------------------- */
	button.orb-wrap {
		border: 0;
		background: none;
		padding: 0;
		color: inherit;
		font: inherit;
		cursor: default;
	}
	button.orb-wrap.tappable {
		cursor: pointer;
	}
	button.orb-wrap:focus-visible {
		outline: none;
	}
	.tap-hint {
		position: absolute;
		bottom: -6px;
		left: 50%;
		transform: translateX(-50%);
		white-space: nowrap;
		font-size: 12px;
		color: #8e8d87;
	}
	.orb-wrap {
		position: relative;
		align-self: center;
		width: min(58vw, 260px);
		aspect-ratio: 1;
		display: grid;
		place-items: center;
		z-index: 1;
	}
	.orb {
		width: 62%;
		aspect-ratio: 1;
		border-radius: 50%;
		background: radial-gradient(circle at 35% 30%, #2d2f37, #15161a 70%);
		box-shadow:
			inset 0 0 0 1px rgb(255 255 255 / 0.08),
			0 30px 80px -20px rgb(0 0 0 / 0.8);
		display: grid;
		place-items: center;
		transition: transform 0.1s linear;
	}
	.core {
		width: 34%;
		aspect-ratio: 1;
		border-radius: 30%;
		background: var(--accent);
		transition:
			transform 0.1s linear,
			border-radius 0.4s ease,
			opacity 0.3s;
		opacity: 0.9;
	}
	.ring {
		position: absolute;
		inset: 0;
		border-radius: 50%;
		border: 1.5px solid rgb(255 255 255 / 0.1);
		transition:
			transform 0.1s linear,
			opacity 0.3s,
			border-color 0.3s;
	}
	.r1 {
		inset: 8%;
	}
	.r2 {
		inset: -6%;
		opacity: 0.5;
	}
	.screen[data-state='idle'] .core,
	.screen[data-state='ended'] .core {
		opacity: 0.35;
	}
	.screen[data-state='ringing'] .ring {
		animation: ringpulse 1.5s ease-out infinite;
	}
	.screen[data-state='ringing'] .r2 {
		animation-delay: 0.4s;
	}
	.screen[data-state='speaking'] .core {
		transform: scale(calc(1 + var(--out) * 0.9));
		border-radius: 50%;
	}
	.screen[data-state='speaking'] .orb {
		transform: scale(calc(1 + var(--out) * 0.06));
	}
	.screen[data-state='hearing'] .r1,
	.screen[data-state='listening'] .r1 {
		transform: scale(calc(1 + var(--mic) * 0.22));
		border-color: rgb(255 255 255 / calc(0.1 + var(--mic) * 0.5));
	}
	.screen[data-state='hearing'] .core {
		transform: scale(calc(0.85 + var(--mic) * 0.3));
		background: #f3f2ee;
	}
	.screen[data-state='thinking'] .r1 {
		border-style: dashed;
		border-color: rgb(255 255 255 / 0.3);
		animation: spin 6s linear infinite;
	}
	.screen[data-state='thinking'] .core {
		animation: breathe 1.4s ease-in-out infinite;
	}

	/* ---- Subtítulos ---------------------------------------------------------- */
	.captions {
		width: 100%;
		max-width: 520px;
		min-height: 110px;
		display: flex;
		flex-direction: column;
		justify-content: flex-end;
		gap: 8px;
		text-align: center;
		z-index: 1;
		transition: opacity 0.3s;
	}
	.captions.hidden {
		opacity: 0;
	}
	.captions p {
		margin: 0;
		overflow: hidden;
		display: -webkit-box;
		-webkit-box-orient: vertical;
	}
	.u {
		font-size: 14px;
		color: #8a8983;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.a {
		font-size: 18px;
		line-height: 1.4;
		color: #f3f2ee;
		-webkit-line-clamp: 4;
		line-clamp: 4;
	}

	/* ---- Controles ------------------------------------------------------------ */
	footer {
		width: 100%;
		max-width: 420px;
		z-index: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 22px;
		margin-top: 18px;
	}
	.row {
		display: flex;
		justify-content: space-between;
		width: 100%;
	}
	.ctl {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
		border: 0;
		background: transparent;
		color: #f3f2ee;
		font-size: 12px;
		width: 96px;
	}
	.ctl :global(svg) {
		width: 64px;
		height: 64px;
		padding: 20px;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.1);
		box-sizing: border-box;
		transition: background 0.15s;
	}
	.ctl.on :global(svg) {
		background: #f3f2ee;
		color: #15161a;
	}
	.ctl span {
		color: #a3a29c;
	}
	.ctl.small {
		width: auto;
	}
	.ctl.small :global(svg) {
		width: 44px;
		height: 44px;
		padding: 12px;
	}
	.hang {
		width: 76px;
		height: 76px;
		border-radius: 50%;
		border: 0;
		background: #e5483b;
		color: #fff;
		display: grid;
		place-items: center;
		box-shadow: 0 14px 34px -10px rgb(229 72 59 / 0.7);
		transition: transform 0.12s;
	}
	.hang :global(svg) {
		transform: rotate(135deg);
	}
	.hang:active,
	.call:active {
		transform: scale(0.94);
	}
	.type {
		display: flex;
		gap: 8px;
		width: 100%;
		background: rgb(255 255 255 / 0.08);
		border-radius: 18px;
		padding: 6px 6px 6px 16px;
	}
	.type input {
		flex: 1;
		min-width: 0;
		border: 0;
		outline: 0;
		background: transparent;
		color: #f3f2ee;
		font: inherit;
		font-size: 16px;
	}
	.pre {
		gap: 10px;
	}
	.call {
		width: 84px;
		height: 84px;
		border-radius: 50%;
		border: 0;
		background: #2fb35b;
		color: #fff;
		display: grid;
		place-items: center;
		box-shadow: 0 16px 40px -12px rgb(47 179 91 / 0.75);
		transition: transform 0.12s;
		animation: invite 2.4s ease-in-out infinite;
	}
	.call-lbl {
		font-size: 14px;
		color: #d9d8d2;
	}
	.note {
		margin: 0 0 8px;
		font-size: 14px;
		color: #a3a29c;
		text-align: center;
		line-height: 1.5;
	}
	.note code {
		font-family: var(--font-mono);
		font-size: 0.9em;
		color: #d9d8d2;
	}

	@keyframes ringpulse {
		0% {
			transform: scale(0.9);
			opacity: 0.6;
			border-color: var(--accent);
		}
		100% {
			transform: scale(1.25);
			opacity: 0;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@keyframes breathe {
		50% {
			transform: scale(0.8);
			opacity: 0.6;
		}
	}
	@keyframes invite {
		50% {
			box-shadow: 0 16px 50px -6px rgb(47 179 91 / 0.9);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.ring,
		.core,
		.call {
			animation: none !important;
		}
	}
	@media (min-height: 800px) {
		.who {
			margin-top: 7vh;
		}
	}
</style>
