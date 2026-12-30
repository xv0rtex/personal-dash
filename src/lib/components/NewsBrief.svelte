<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { timeAgo } from '#lib/time.ts';
	import type { BriefCategory, NewsBrief } from '#lib/server/news-brief.ts';
	import { page } from '$app/state';
	import { newsScript } from '#lib/news-script.ts';

	/** El resumen de las noticias de una categoría (lo pide al abrirse y al cambiar de categoría). */
	let { cat, onclose }: { cat: BriefCategory; onclose?: () => void } = $props();

	let brief = $state<NewsBrief | null>(null);
	let loading = $state(false);
	let error = $state('');

	async function load(fresh = false) {
		loading = true;
		error = '';
		try {
			brief = (await api<{ brief: NewsBrief }>(`/api/news/brief?cat=${cat}${fresh ? '&fresh=1' : ''}`)).brief;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		cat;
		stop();
		brief = null;
		load();
	});

	// ---- Escucharlo (la voz del propio navegador o móvil: sin coste ni servidor) ----
	const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
	let playing = $state<'off' | 'loading' | 'on' | 'paused'>('off');
	/** Con servidor de voz, la voz de TARS; si no (o si falla), la del navegador */
	const tts = $derived(!!(page.data as { flags?: { tts?: boolean } }).flags?.tts);
	let audio: HTMLAudioElement | null = null;

	/** La voz de TARS: un MP3 del servidor, y el punto que va leyendo según por dónde va */
	function speakTars() {
		if (!brief) return;
		const my = ++run;
		const parts = newsScript(cat, brief);
		const total = parts.reduce((n, p) => n + p.length, 0);
		const a = new Audio(`/api/news/speak?cat=${cat}&v=${brief.createdAt}`);
		audio = a;
		playing = 'loading';
		a.oncanplay = () => {
			if (my !== run || playing !== 'loading') return;
			a.play()
				.then(() => (playing = 'on'))
				.catch(() => {
					playing = 'off';
				});
		};
		a.ontimeupdate = () => {
			if (my !== run || !a.duration) return;
			const at = (a.currentTime / a.duration) * total;
			let acc = 0;
			let i = 0;
			for (; i < parts.length; i++) {
				acc += parts[i].length;
				if (at < acc) break;
			}
			current = i - 1;
		};
		a.onended = () => {
			if (my !== run) return;
			playing = 'off';
			current = -1;
			audio = null;
		};
		a.onerror = () => {
			if (my !== run) return;
			// Sin voz de TARS (servidor caído, sin créditos…): la del navegador
			audio = null;
			if (canSpeak) speak();
			else playing = 'off';
		};
		a.load();
	}
	let current = $state(-1);
	let run = 0;

	function voice(): SpeechSynthesisVoice | undefined {
		const vs = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('es'));
		const es = vs.filter((v) => /es[-_]es/i.test(v.lang));
		const pick = (list: SpeechSynthesisVoice[]) =>
			list.find((v) => /google|mónica|monica|lucía|lucia|marisol|helena|natural|premium|enhanced/i.test(v.name)) ?? list.find((v) => v.localService) ?? list[0];
		return pick(es) ?? pick(vs);
	}

	/** Lee cada punto por separado (Chrome corta las frases muy largas) y marca el que va leyendo */
	function speak() {
		if (!brief) return;
		speechSynthesis.cancel();
		const my = ++run;
		const parts = newsScript(cat, brief);
		const v = voice();
		const next = (i: number) => {
			if (my !== run) return;
			if (i >= parts.length) {
				playing = 'off';
				current = -1;
				return;
			}
			current = i - 1;
			const u = new SpeechSynthesisUtterance(parts[i]);
			u.lang = v?.lang ?? 'es-ES';
			if (v) u.voice = v;
			u.rate = 1.05;
			u.onend = () => next(i + 1);
			u.onerror = (e) => {
				if (e.error !== 'interrupted' && e.error !== 'canceled') next(i + 1);
			};
			speechSynthesis.speak(u);
		};
		playing = 'on';
		next(0);
	}

	function toggle() {
		if (playing === 'off') return tts ? speakTars() : speak();
		if (playing === 'loading') return stop();
		if (playing === 'on') {
			if (audio) audio.pause();
			else speechSynthesis.pause();
			playing = 'paused';
		} else {
			if (audio) audio.play().catch(() => {});
			else speechSynthesis.resume();
			playing = 'on';
		}
	}

	function stop() {
		run++;
		if (audio) {
			audio.pause();
			audio.removeAttribute('src');
			audio = null;
		}
		if (canSpeak) speechSynthesis.cancel();
		playing = 'off';
		current = -1;
	}

	$effect(() => {
		// Las voces cargan tarde en algunos navegadores
		if (canSpeak) speechSynthesis.getVoices();
		return stop;
	});

	const LABEL: Record<BriefCategory, string> = { actualidad: 'Actualidad', ciber: 'Ciberseguridad', all: 'Actualidad y ciber' };
</script>

<div class="brief" aria-live="polite">
	<div class="bh">
		<span class="bt"><Icon name="sparkle" size={15} />Resumen · {LABEL[cat]}</span>
		<span class="ba">
			{#if brief && !loading}
				<span class="tiny muted">{timeAgo(brief.createdAt)} · {brief.headlines} titulares</span>
				{#if canSpeak || tts}
					<button class="listen" class:on={playing !== 'off'} onclick={toggle} aria-label={playing === 'on' ? 'Pausar' : playing === 'paused' ? 'Seguir' : playing === 'loading' ? 'Cancelar' : 'Escuchar el resumen'}>
						<Icon name={playing === 'on' ? 'pause' : playing === 'paused' ? 'play' : 'volume'} size={14} />
						<span>{playing === 'on' ? 'Pausar' : playing === 'paused' ? 'Seguir' : playing === 'loading' ? 'Preparando…' : 'Escuchar'}</span>
					</button>
					{#if playing !== 'off'}<button class="link" onclick={stop}>Parar</button>{/if}
				{/if}
				<button class="link" onclick={() => { stop(); load(true); }}>Rehacer</button>
			{/if}
			{#if onclose}<button class="x" onclick={() => { stop(); onclose(); }} aria-label="Cerrar el resumen"><Icon name="close" size={14} /></button>{/if}
		</span>
	</div>
	{#if loading}
		<div class="skel" aria-label="Haciendo el resumen">
			<span></span><span></span><span class="short"></span>
		</div>
		<p class="tiny muted">Leyendo los titulares… (unos segundos)</p>
	{:else if error}
		<p class="small err">{error} <button class="link" onclick={() => load(true)}>Reintentar</button></p>
	{:else if brief}
		<ol>
			{#each brief.points as p, i}
				<li class:reading={current === i}>
					<strong>{p.title}.</strong>
					{p.text}
					{#if p.sources.length}
						<span class="srcs">
							{#each p.sources as s}
								<a href={s.link} target="_blank" rel="noreferrer noopener" title={s.title}>{s.source}</a>
							{/each}
						</span>
					{/if}
				</li>
			{/each}
		</ol>
		<p class="tiny muted foot">Hecho con Claude Haiku a partir de los titulares de tus fuentes: si algo importa, abre la noticia.</p>
	{/if}
</div>

<style>
	.brief {
		background: var(--card-2);
		border: 1px solid var(--line-soft);
		border-radius: var(--radius-lg);
		padding: 14px 16px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.bh {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		flex-wrap: wrap;
	}
	.bt {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		font-weight: 600;
		font-size: 14px;
	}
	.ba {
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		color: var(--link);
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}
	.x {
		border: 0;
		background: none;
		color: var(--muted);
		display: grid;
		place-items: center;
		padding: 4px;
		border-radius: 8px;
		cursor: pointer;
	}
	.x:hover {
		background: var(--chip);
		color: var(--ink);
	}
	ol {
		margin: 0;
		padding-left: 20px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		font-size: 14px;
		line-height: 1.5;
	}
	li::marker {
		color: var(--muted-2);
		font-family: var(--font-mono);
		font-size: 12px;
	}
	.srcs {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-left: 4px;
		vertical-align: baseline;
	}
	.srcs a {
		font-size: 11px;
		padding: 1px 7px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
		text-decoration: none;
		white-space: nowrap;
	}
	.srcs a:hover {
		color: var(--ink);
		background: var(--line);
	}
	.err {
		color: var(--danger-ink);
		margin: 0;
	}
	.foot {
		margin: 0;
	}
	.skel {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.skel span {
		height: 12px;
		border-radius: 6px;
		background: linear-gradient(90deg, var(--chip), var(--line-soft), var(--chip));
		background-size: 200% 100%;
		animation: sh 1.2s infinite linear;
	}
	.skel .short {
		width: 60%;
	}
	p.tiny {
		margin: 0;
	}
	@keyframes sh {
		from {
			background-position: 200% 0;
		}
		to {
			background-position: -200% 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.skel span {
			animation: none;
		}
	}
	.listen {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		border: 1px solid var(--line);
		background: var(--card);
		color: var(--ink);
		font: inherit;
		font-size: 13px;
		padding: 4px 10px 4px 8px;
		border-radius: 999px;
		cursor: pointer;
	}
	.listen.on {
		background: var(--ink);
		color: var(--bg);
		border-color: var(--ink);
	}
	li {
		transition: background 0.2s;
		border-radius: 8px;
	}
	li.reading {
		background: color-mix(in srgb, var(--link) 12%, transparent);
		box-shadow: 0 0 0 6px color-mix(in srgb, var(--link) 12%, transparent);
	}
</style>
