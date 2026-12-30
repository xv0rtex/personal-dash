<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import StepsPanel from '#lib/components/StepsPanel.svelte';
	import type { Progress } from '#lib/steps.ts';
	import { tick } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Icon from './Icon.svelte';
	import { api } from '#lib/api.ts';
	import { boldMd, ui } from '#lib/ui.svelte.ts';
	import { markdown } from '#lib/md.ts';

	type Action = {
		id: string;
		tool: string;
		status: 'done' | 'pending' | 'cancelled' | 'undone' | 'failed';
		summary: string;
		detail: string | null;
		undoable: boolean;
		destructive: boolean;
	};
	type FileMeta = { id: string; name: string; type: string; size: number };
	type Msg = { role: 'user' | 'assistant'; content: string; actions?: Action[]; voice?: boolean; files?: FileMeta[]; steps?: Progress };

	let { voice = false }: { voice?: boolean } = $props();

	// Dos conversaciones: con tu dashboard o limpia (sin nada tuyo, para el trabajo)
	type Mode = 'dash' | 'plain';
	const KEYS: Record<Mode, string> = { dash: 'vida.chat.v1', plain: 'vida.chat.plain.v1' };
	const MODELS = [
		{ id: 'haiku', name: 'Haiku', hint: 'Rápido' },
		{ id: 'sonnet', name: 'Sonnet', hint: 'Equilibrado' },
		{ id: 'opus', name: 'Opus', hint: 'El más listo, más lento' }
	] as const;
	type ModelId = (typeof MODELS)[number]['id'];
	const pref = <T extends string>(k: string, ok: readonly T[], def: T): T => {
		try {
			const v = localStorage.getItem(k) as T | null;
			return v && ok.includes(v) ? v : def;
		} catch {
			return def;
		}
	};
	const keep = (k: string, v: string) => {
		try {
			localStorage.setItem(k, v);
		} catch {
			/* sin almacenamiento */
		}
	};
	let mode = $state<Mode>(pref('vida.chat.mode', ['dash', 'plain'] as const, 'dash'));
	let plainModel = $state<ModelId>(pref('vida.chat.plainModel', ['haiku', 'sonnet', 'opus'] as const, 'sonnet'));
	let messages = $state<Msg[]>(load());
	let copied = $state<number | null>(null);

	function setMode(m: Mode) {
		if (m === mode || busy) return;
		save();
		mode = m;
		messages = load();
		chatId = loadId();
		keep('vida.chat.mode', m);
		if (view === 'history') loadHistory();
		tick().then(() => {
			field?.focus();
			scrollDown(false);
		});
	}

	function setModel(m: ModelId) {
		plainModel = m;
		keep('vida.chat.plainModel', m);
	}

	async function copy(text: string, i: number) {
		try {
			await navigator.clipboard.writeText(text);
			copied = i;
			setTimeout(() => copied === i && (copied = null), 1500);
		} catch {
			ui.toast('No he podido copiarlo', 'error');
		}
	}
	let input = $state('');
	let busy = $state(false);
	/** Segundos que lleva trabajando (el chat limpio con archivos puede tardar) */
	let waited = $state(0);
	// Lo que va haciendo el chat limpio mientras responde
	let live = $state<Progress | null>(null);
	let liveJob = $state<string | null>(null);
	let stoppable = $state(false);
	let stopping = $state(false);

	// ---- Archivos del chat limpio ----------------------------------------------
	type Pending = { key: number; name: string; size: number; status: 'up' | 'ok' | 'err'; meta?: FileMeta; error?: string };
	const MAX_FILE = 20 * 1024 * 1024;
	let attach = $state<Pending[]>([]);
	let picker: HTMLInputElement | undefined = $state();
	let dragging = $state(false);
	let nextKey = 0;
	const uploading = $derived(attach.some((a) => a.status === 'up'));
	const ready = $derived(attach.filter((a) => a.status === 'ok' && a.meta).map((a) => a.meta!));

	const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} MB`);
	const isImage = (f: FileMeta) => /^image\/(png|jpeg|gif|webp)/.test(f.type);
	const fileUrl = (f: FileMeta, view = false) => `/api/assistant/files/${f.id}${view ? '?ver' : ''}`;
	const viewable = (f: FileMeta) => /^(image\/(png|jpeg|gif|webp)|application\/pdf|text\/plain)/.test(f.type);

	async function addFiles(list: FileList | File[] | null | undefined) {
		const all = [...(list ?? [])];
		if (!all.length) return;
		for (const file of all.slice(0, 10)) {
			const p: Pending = { key: nextKey++, name: file.name || 'archivo', size: file.size, status: 'up' };
			if (file.size > MAX_FILE) {
				p.status = 'err';
				p.error = 'Pasa de 20 MB';
			}
			attach.push(p);
			if (p.status === 'err') continue;
			const item = attach[attach.length - 1];
			try {
				const res = await fetch('/api/assistant/files', {
					method: 'POST',
					// Siempre como binario (text/plain o multipart serían «formularios» para la protección CSRF)
					headers: { 'x-filename': encodeURIComponent(item.name), 'x-filetype': file.type || '', 'content-type': 'application/octet-stream' },
					body: file
				});
				const data = await res.json().catch(() => null);
				if (!res.ok) throw new Error(data?.message ?? `Error ${res.status}`);
				item.meta = data as FileMeta;
				item.status = 'ok';
			} catch (e) {
				item.status = 'err';
				item.error = e instanceof Error ? e.message : String(e);
			}
		}
		field?.focus();
	}
	const unattach = (key: number) => (attach = attach.filter((a) => a.key !== key));

	// «Al Mac»: a la carpeta que se sincroniza con tu Mac (solo si hay uno vinculado)
	const mac = $derived(!!page.data.flags?.mac);
	let sentMac = $state<string[]>([]);
	async function toMac(f: FileMeta) {
		try {
			const r = await api<{ path: string }>('/api/sync/send', { body: { kind: 'chat', id: f.id } });
			sentMac = [...sentMac, f.id];
			ui.toast(`En tu Mac: ${r.path}`);
		} catch (e) {
			ui.error(e);
		}
	}

	function onPaste(e: ClipboardEvent) {
		const files = e.clipboardData?.files;
		if (files?.length) {
			e.preventDefault();
			addFiles(files);
		}
	}
	function onDrag(e: DragEvent, over: boolean) {
		if (!e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		dragging = over;
	}
	function onDrop(e: DragEvent) {
		if (!e.dataTransfer?.files.length) return;
		e.preventDefault();
		dragging = false;
		addFiles(e.dataTransfer.files);
	}

	// Respuesta del chat limpio: se lanza y se pregunta cada poco (aguanta respuestas largas)
	const JOB_KEY = 'vida.chat.plain.job';
	async function stopJob() {
		if (!liveJob) return;
		stopping = true;
		try {
			await api(`/api/assistant/jobs/${liveJob}`, { method: 'DELETE', body: {} });
			ui.toast('Parando: te llega lo que llevaba');
		} catch (e) {
			stopping = false;
			ui.error(e);
		}
	}

	async function waitJob(job: string): Promise<{ reply: string; files?: FileMeta[]; steps?: Progress; actions?: Action[] }> {
		liveJob = job;
		try {
			if (mode === 'plain') sessionStorage.setItem(JOB_KEY, job);
		} catch {
			/* sin almacenamiento */
		}
		const t0 = Date.now();
		try {
			for (;;) {
				await new Promise((r) => setTimeout(r, Date.now() - t0 < 6000 ? 600 : Date.now() - t0 < 20_000 ? 1200 : 2500));
				waited = Math.round((Date.now() - t0) / 1000);
				const r = await api<{ status: string; reply?: string; files?: FileMeta[]; actions?: Action[]; error?: string; seconds?: number; progress?: Progress | null; steps?: Progress; stoppable?: boolean }>(
					`/api/assistant/jobs/${job}`
				);
				if (r.seconds) waited = r.seconds;
				if (r.progress) live = r.progress;
				stoppable = !!r.stoppable;
				if (r.status === 'done') return { reply: r.reply ?? '', files: r.files, steps: r.steps, actions: r.actions };
				if (r.status === 'error') throw new Error(r.error ?? 'Error');
			}
		} finally {
			waited = 0;
			live = null;
			liveJob = null;
			stoppable = stopping = false;
			try {
				sessionStorage.removeItem(JOB_KEY);
			} catch {
				/* sin almacenamiento */
			}
		}
	}
	let scroller: HTMLDivElement | undefined = $state();
	let field: HTMLTextAreaElement | undefined = $state();
	let panel: HTMLElement | undefined = $state();

	// En el móvil, el teclado no encoge la ventana en iOS: ajustamos el panel
	// al viewport visible para que la barra de escribir quede siempre encima.
	$effect(() => {
		if (!ui.assistantOpen || typeof window === 'undefined') return;
		const vv = window.visualViewport;
		const mobile = window.matchMedia('(max-width: 899px)');
		const root = document.documentElement;
		const prevOverflow = root.style.overflow;
		root.style.overflow = 'hidden';
		const apply = () => {
			if (!panel) return;
			if (vv && mobile.matches) {
				panel.style.height = `${vv.height}px`;
				panel.style.top = `${vv.offsetTop}px`;
				panel.style.bottom = 'auto';
				panel.classList.toggle('kb', window.innerHeight - vv.height > 120);
			} else {
				panel.style.height = '';
				panel.style.top = '';
				panel.style.bottom = '';
				panel.classList.remove('kb');
			}
		};
		const onResize = () => {
			apply();
			scrollDown(false);
		};
		vv?.addEventListener('resize', onResize);
		vv?.addEventListener('scroll', apply);
		tick().then(apply);
		return () => {
			vv?.removeEventListener('resize', onResize);
			vv?.removeEventListener('scroll', apply);
			root.style.overflow = prevOverflow;
		};
	});

	// ---- Notas de voz ----------------------------------------------------
	let rec = $state<'idle' | 'starting' | 'rec' | 'sending'>('idle');
	let secs = $state(0);
	let levels = $state<number[]>(Array(28).fill(0));
	let recorder: MediaRecorder | null = null;
	let chunks: Blob[] = [];
	let stream: MediaStream | null = null;
	let timer: ReturnType<typeof setInterval> | null = null;
	let raf = 0;
	let audioCtx: AudioContext | null = null;
	let discard = false;
	const MAX_SECS = 120;

	function pickMime() {
		const opts = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
		return opts.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
	}

	async function startRec() {
		if (rec !== 'idle' || busy) return;
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
			ui.toast('Este navegador no puede grabar audio', 'error');
			return;
		}
		rec = 'starting';
		try {
			stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
		} catch {
			rec = 'idle';
			ui.toast('No tengo permiso para usar el micrófono', 'error');
			return;
		}
		const mime = pickMime();
		recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
		chunks = [];
		discard = false;
		recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
		recorder.onstop = finishRec;
		recorder.start(250);
		rec = 'rec';
		secs = 0;
		timer = setInterval(() => {
			secs++;
			if (secs >= MAX_SECS) stopRec(true);
		}, 1000);
		// Medidor de nivel para que se vea que está escuchando
		try {
			audioCtx = new AudioContext();
			const an = audioCtx.createAnalyser();
			an.fftSize = 256;
			audioCtx.createMediaStreamSource(stream).connect(an);
			const buf = new Uint8Array(an.frequencyBinCount);
			let last = 0;
			const loop = (t: number) => {
				raf = requestAnimationFrame(loop);
				if (t - last < 70) return;
				last = t;
				an.getByteTimeDomainData(buf);
				let peak = 0;
				for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
				levels = [...levels.slice(1), Math.min(1, peak / 64)];
			};
			raf = requestAnimationFrame(loop);
		} catch {
			/* sin medidor */
		}
	}

	function cleanupRec() {
		if (timer) clearInterval(timer);
		timer = null;
		cancelAnimationFrame(raf);
		audioCtx?.close().catch(() => {});
		audioCtx = null;
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		levels = Array(28).fill(0);
	}

	function stopRec(sendIt: boolean) {
		if (rec !== 'rec' || !recorder) return;
		discard = !sendIt;
		recorder.stop();
		cleanupRec();
	}

	async function finishRec() {
		const type = recorder?.mimeType || chunks[0]?.type || 'audio/webm';
		recorder = null;
		if (discard || !chunks.length) {
			rec = 'idle';
			return;
		}
		const blob = new Blob(chunks, { type: type.split(';')[0] });
		chunks = [];
		rec = 'sending';
		try {
			const res = await fetch('/api/transcribe', { method: 'POST', headers: { 'content-type': blob.type }, body: blob });
			const data = (await res.json().catch(() => null)) as { text?: string; message?: string } | null;
			if (!res.ok || !data?.text) throw new Error(data?.message ?? `Error ${res.status}`);
			rec = 'idle';
			await send(data.text, true);
		} catch (e) {
			rec = 'idle';
			ui.toast(`No he podido entender el audio: ${e instanceof Error ? e.message : e}`, 'error');
		}
	}

	const clock = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;

	const suggestions = ['¿Qué tengo mañana?', 'Apunta en la compra leche y huevos', 'Resume las noticias de ciber', '¿A qué hora salgo el jueves?'];

	function load(): Msg[] {
		try {
			return JSON.parse(sessionStorage.getItem(KEYS[mode]) ?? '[]');
		} catch {
			return [];
		}
	}
	/** remote: también al historial del servidor (tras cada respuesta) */
	function save(remote = false) {
		try {
			sessionStorage.setItem(KEYS[mode], JSON.stringify(messages.slice(-40)));
			sessionStorage.setItem(`${KEYS[mode]}.id`, chatId);
		} catch {
			/* sin almacenamiento */
		}
		if (remote && messages.length) persist();
	}

	// ---- Historial de conversaciones ---------------------------------------------
	const newId = () => crypto.randomUUID().replaceAll('-', '').slice(0, 20);
	function loadId(): string {
		try {
			const v = sessionStorage.getItem(`${KEYS[mode]}.id`);
			if (v) return v;
		} catch {
			/* sin almacenamiento */
		}
		return newId();
	}
	let chatId = $state(loadId());

	function persist(): Promise<void> {
		const body = { mode, messages: $state.snapshot(messages) };
		return api(`/api/chats/${chatId}`, { method: 'PUT', body })
			.then(() => undefined)
			.catch((e) => console.warn('[historial]', e));
	}

	type ChatSummary = { id: string; mode: Mode; title: string; updated_at: number; count: number; preview: string };
	let view = $state<'chat' | 'history'>('chat');
	let hist = $state<ChatSummary[]>([]);
	let histQ = $state('');
	let histLoading = $state(false);
	let histAsk = $state<string | null>(null);
	let histTimer: ReturnType<typeof setTimeout> | null = null;

	async function loadHistory() {
		histLoading = true;
		try {
			hist = await api<ChatSummary[]>(`/api/chats?mode=${mode}&q=${encodeURIComponent(histQ.trim())}`);
		} catch (e) {
			ui.error(e);
		} finally {
			histLoading = false;
		}
	}
	function openHistory() {
		histAsk = null;
		view = 'history';
		loadHistory();
	}
	function searchHistory() {
		if (histTimer) clearTimeout(histTimer);
		histTimer = setTimeout(loadHistory, 250);
	}
	async function openChat(id: string) {
		if (busy) return;
		try {
			const c = await api<{ id: string; mode: Mode; messages: Msg[] }>(`/api/chats/${id}`);
			if (c.mode !== mode) {
				save();
				mode = c.mode;
				keep('vida.chat.mode', mode);
			}
			messages = c.messages;
			chatId = c.id;
			attach = [];
			save();
			view = 'chat';
			await tick();
			scrollDown(false);
			field?.focus();
		} catch (e) {
			ui.error(e);
		}
	}
	// Desde la búsqueda global: abrir una conversación guardada
	$effect(() => {
		const id = ui.openChatId;
		if (!id || !ui.assistantOpen) return;
		ui.openChatId = null;
		tick().then(() => openChat(id));
	});

	async function removeChat(id: string) {
		try {
			await api(`/api/chats/${id}`, { method: 'DELETE', body: {} });
			hist = hist.filter((h) => h.id !== id);
			histAsk = null;
			if (id === chatId) clear();
		} catch (e) {
			ui.error(e);
		}
	}

	/** Grupos por fecha: hoy, ayer, esta semana… */
	const histGroups = $derived.by(() => {
		const now = new Date();
		const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
		const groups: { label: string; items: ChatSummary[] }[] = [];
		for (const h of hist) {
			const label =
				h.updated_at >= day0 ? 'Hoy' : h.updated_at >= day0 - 86_400_000 ? 'Ayer' : h.updated_at >= day0 - 6 * 86_400_000 ? 'Esta semana' : h.updated_at >= day0 - 30 * 86_400_000 ? 'Este mes' : 'Anteriores';
			const g = groups.at(-1);
			if (g?.label === label) g.items.push(h);
			else groups.push({ label, items: [h] });
		}
		return groups;
	});
	function histWhen(ms: number) {
		const d = new Date(ms);
		const now = new Date();
		const hm = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: false });
		if (d.toDateString() === now.toDateString()) return hm;
		if (now.getTime() - ms < 6 * 86_400_000) return `${d.toLocaleDateString('es-ES', { weekday: 'short' })} ${hm}`;
		return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
	}

	$effect(() => {
		if (ui.assistantOpen) {
			if (ui.assistantOpener && !busy) {
				const q = ui.assistantOpener;
				ui.assistantOpener = '';
				if (mode !== 'dash') setMode('dash');
				// Si ya es la última, se sigue ahí; si no, conversación nueva (la de antes queda en el historial)
				if (messages.at(-1)?.content !== q) {
					clear();
					messages.push({ role: 'assistant', content: q });
					save();
				}
			}
			if (ui.assistantDraft) {
				const d = ui.assistantDraft;
				ui.assistantDraft = '';
				// Lo que llega de otras partes del dashboard es para el Claude con contexto
				if (mode !== 'dash') setMode('dash');
				if (d) send(d);
			}
			tick().then(() => {
				field?.focus();
				scrollDown();
			});
		}
	});

	function scrollDown(smooth = true) {
		scroller?.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
	}

	async function send(text = input, fromVoice = false) {
		const content = text.trim();
		const files = ready;
		if ((!content && !files.length) || busy || uploading) return;
		if (!fromVoice) input = '';
		messages.push({ role: 'user', content, voice: fromVoice || undefined, files: files.length ? files : undefined });
		if (files.length) attach = attach.filter((a) => a.status === 'err');
		busy = true;
		await tick();
		scrollDown();
		try {
			if (mode === 'plain') {
				const history = messages.map((m) => ({ role: m.role, content: m.content, files: m.files?.map((f) => f.id) }));
				// Al historial ya con tu pregunta: si cierras la web, el servidor apunta ahí la respuesta
				save();
				await persist();
				const { job } = await api<{ job: string }>('/api/assistant', { body: { messages: history, mode: 'plain', model: plainModel, chat: chatId } });
				const r = await waitJob(job);
				messages.push({ role: 'assistant', content: r.reply, files: r.files?.length ? r.files : undefined, steps: r.steps });
				return;
			}
			const history = messages.map((m) => ({ role: m.role, content: m.content, files: m.files?.map((f) => f.id) }));
			const { job } = await api<{ job: string }>('/api/assistant', { body: { messages: history, job: true } });
			const r = await waitJob(job);
			const actions = r.actions ?? [];
			messages.push({ role: 'assistant', content: r.reply, actions, steps: r.steps });
			if (actions.some((a) => a.status === 'done')) invalidateAll();
		} catch (e) {
			messages.push({ role: 'assistant', content: `No he podido responder: ${e instanceof Error ? e.message : e}` });
		} finally {
			busy = false;
			save(true);
			await tick();
			scrollDown();
		}
	}

	async function act(a: Action, op: 'confirm' | 'cancel' | 'undo') {
		try {
			const r = await api<Action>(`/api/actions/${a.id}/${op}`, { body: {} });
			Object.assign(a, r);
			save(true);
			if (op !== 'cancel') invalidateAll();
			if (op === 'undo') ui.toast('Deshecho');
		} catch (e) {
			ui.error(e);
		}
	}

	function clear() {
		messages = [];
		attach = [];
		chatId = newId();
		view = 'chat';
		save();
	}

	// Si se recargó la página mientras el chat limpio trabajaba, se sigue esperando la respuesta
	$effect(() => {
		let job: string | null = null;
		try {
			job = sessionStorage.getItem(JOB_KEY);
		} catch {
			/* sin almacenamiento */
		}
		if (!job || mode !== 'plain' || busy) return;
		busy = true;
		waitJob(job)
			.then((r) => messages.push({ role: 'assistant', content: r.reply, files: r.files?.length ? r.files : undefined, steps: r.steps }))
			.catch((e) => messages.push({ role: 'assistant', content: `No he podido responder: ${e instanceof Error ? e.message : e}` }))
			.finally(() => {
				busy = false;
				save(true);
			});
	});

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			send();
		}
		if (e.key === 'Escape') ui.assistantOpen = false;
	}

	$effect(() => {
		// Si se cierra el panel grabando, se descarta
		if (!ui.assistantOpen && rec === 'rec') stopRec(false);
	});

	const icon = (tool: string) =>
		tool.includes('event') ? 'calendar' : tool.includes('todo') ? 'check' : tool.includes('habit') ? 'habit' : tool.includes('home') ? 'home' : 'sparkle';
</script>

{#if ui.assistantOpen}
	<button class="scrim" aria-label="Cerrar asistente" onclick={() => (ui.assistantOpen = false)}></button>
	<aside
		class="panel"
		class:dragging
		aria-label="Asistente Claude"
		bind:this={panel}
		ondragover={(e) => onDrag(e, true)}
		ondragleave={(e) => {
			if (!panel?.contains(e.relatedTarget as Node)) dragging = false;
		}}
		ondrop={onDrop}
	>
		{#if dragging}
			<div class="dropzone" aria-hidden="true"><Icon name="clip" size={22} /><span>Suelta aquí para dárselo a Claude (chat limpio)</span></div>
		{/if}
		<header>
			<div class="who">
				<span class="logo" class:plain={mode === 'plain'}><span></span></span>
				<div>
					<strong>Claude</strong>
					<span class="tiny muted">{mode === 'plain' ? 'Sin contexto: no sabe nada de ti' : 'Con acceso a tu dashboard'}</span>
				</div>
			</div>
			<div class="head-actions">
				{#if view === 'history'}
					<button class="btn btn-sm btn-soft" onclick={() => (view = 'chat')}><Icon name="back" size={14} />Volver</button>
				{:else}
					<button class="btn btn-sm btn-soft" onclick={openHistory} disabled={busy} title="Conversaciones anteriores"><Icon name="clock" size={14} /><span class="hl">Historial</span></button>
				{/if}
				{#if messages.length || view === 'history'}
					<button class="btn btn-sm btn-soft" onclick={clear} disabled={busy}>Nueva</button>
				{/if}
				<button class="btn btn-icon btn-soft close" onclick={() => (ui.assistantOpen = false)} aria-label="Cerrar">
					<Icon name="close" size={16} />
				</button>
			</div>
		</header>

		<div class="modes">
			<div class="seg" role="tablist" aria-label="Tipo de conversación">
				<button role="tab" aria-selected={mode === 'dash'} onclick={() => setMode('dash')} disabled={busy && mode !== 'dash'}>Con tu dashboard</button>
				<button role="tab" aria-selected={mode === 'plain'} onclick={() => setMode('plain')} disabled={busy && mode !== 'plain'}>Limpio</button>
			</div>
			{#if mode === 'plain'}
				<div class="models" role="group" aria-label="Modelo">
					{#each MODELS as m (m.id)}
						<button aria-pressed={plainModel === m.id} onclick={() => setModel(m.id)} title={m.hint}>{m.name}</button>
					{/each}
				</div>
			{/if}
		</div>

		{#if view === 'history'}
			<div class="scroll hist">
				<label class="sr-only" for="hist-q">Buscar en el historial</label>
				<input id="hist-q" class="input hsearch" type="search" placeholder="Buscar en las conversaciones {mode === 'plain' ? 'limpias' : 'con tu dashboard'}…" bind:value={histQ} oninput={searchHistory} />
				{#if histLoading && !hist.length}
					<p class="small muted hempty">Cargando…</p>
				{:else if !hist.length}
					<p class="small muted hempty">{histQ.trim() ? 'Nada con eso.' : 'Aún no hay conversaciones guardadas aquí.'}</p>
				{/if}
				{#each histGroups as g (g.label)}
					<span class="hgroup">{g.label}</span>
					{#each g.items as h (h.id)}
						<div class="hitem" class:current={h.id === chatId}>
							<button class="hopen" onclick={() => openChat(h.id)} disabled={busy}>
								<span class="ht" translate="no">{h.title}</span>
								{#if h.preview}<span class="hp">{h.preview}</span>{/if}
								<span class="hm mono">{histWhen(h.updated_at)} · {h.count} {h.count === 1 ? 'mensaje' : 'mensajes'}</span>
							</button>
							{#if histAsk === h.id}
								<span class="hdel">
									<button class="btn btn-sm btn-danger" onclick={() => removeChat(h.id)}>Borrar</button>
									<button class="btn btn-sm btn-soft" onclick={() => (histAsk = null)}>No</button>
								</span>
							{:else}
								<button class="btn btn-icon btn-ghost hx" onclick={() => (histAsk = h.id)} aria-label="Borrar «{h.title}»"><Icon name="trash" size={15} /></button>
							{/if}
						</div>
					{/each}
				{/each}
			</div>
		{:else}
		<div class="scroll" bind:this={scroller}>
			{#if messages.length === 0}
				<div class="empty">
					{#if mode === 'plain'}
						<p class="serif hello">Sesión limpia</p>
						<p class="small muted">Este Claude no ve tu agenda, tus proyectos ni tu memoria, y no apunta en tu memoria nada de lo que hables aquí (la conversación sí queda en el historial, de donde la puedes borrar). Para cosas del trabajo o cualquier pregunta suelta.</p>
						<p class="small muted">Puedes pasarle PDF, imágenes o documentos (con el clip, arrastrándolos o pegándolos) y te devuelve los archivos que prepare para descargar. Tus conversaciones anteriores están en Historial.</p>
					{:else}
						<p class="serif hello">¿En qué te echo una mano?</p>
						<p class="small muted">Puedo mirar y cambiar tu calendario, recordatorios, hábitos, cuentas atrás y la casa. Lo que borre te lo pregunto antes.</p>
					{/if}
				</div>
			{/if}
			{#each messages as m, i}
				{#if m.role === 'user'}
					{#if m.files?.length}
						<div class="ufiles">
							{#each m.files as f (f.id)}
								{#if isImage(f)}
									<a class="thumb" href={fileUrl(f, true)} target="_blank" rel="noopener" title={f.name}><img src={fileUrl(f, true)} alt={f.name} loading="lazy" /></a>
								{:else}
									<a class="fchip" href={viewable(f) ? fileUrl(f, true) : fileUrl(f)} target="_blank" rel="noopener" title={f.name}>
										<Icon name="file" size={15} /><span class="fn" translate="no">{f.name}</span><span class="fs">{kb(f.size)}</span>
									</a>
								{/if}
							{/each}
						</div>
					{/if}
					{#if m.content}
						<div class="bubble user" translate="no">{#if m.voice}<span class="vtag"><Icon name="mic" size={12} /></span>{/if}{m.content}</div>
					{/if}
				{:else}
					<div class="reply">
						{#if m.steps}<div class="msteps"><StepsPanel progress={m.steps} /></div>{/if}
						{#if m.content}
							{#if mode === 'plain'}
								<div class="text md" translate="no">{@html markdown(m.content)}</div>
								<button class="copy" onclick={() => copy(m.content, i)}>
									<Icon name="check" size={12} />{copied === i ? 'Copiado' : 'Copiar'}
								</button>
							{:else}
								<div class="text" translate="no">{@html boldMd(m.content)}</div>
							{/if}
						{/if}
						{#each m.files ?? [] as f (f.id)}
							<div class="outfile">
								{#if isImage(f)}
									<a class="preview" href={fileUrl(f, true)} target="_blank" rel="noopener"><img src={fileUrl(f, true)} alt={f.name} loading="lazy" /></a>
								{/if}
								<div class="of-row">
									<span class="of-ic"><Icon name="file" size={18} /></span>
									<div class="of-info">
										<strong class="small" translate="no">{f.name}</strong>
										<span class="tiny muted">{kb(f.size)}</span>
									</div>
									{#if viewable(f) && !isImage(f)}
										<a class="btn btn-sm btn-soft" href={fileUrl(f, true)} target="_blank" rel="noopener">Ver</a>
									{/if}
									{#if mac}
										<button class="btn btn-sm btn-soft" onclick={() => toMac(f)} disabled={sentMac.includes(f.id)} title="Dejarlo en la carpeta Dash de tu Mac">
											<Icon name={sentMac.includes(f.id) ? 'check' : 'arrow'} size={14} />{sentMac.includes(f.id) ? 'En el Mac' : 'Al Mac'}
										</button>
									{/if}
									<a class="btn btn-sm btn-dark" href={fileUrl(f)} download={f.name}><Icon name="download" size={14} />Descargar</a>
								</div>
							</div>
						{/each}
						{#each m.actions ?? [] as a (a.id)}
							<div class="action" class:pending={a.status === 'pending'} class:dim={a.status === 'cancelled' || a.status === 'undone'} class:failed={a.status === 'failed'}>
								{#if a.status === 'pending'}
									<span class="warn"><Icon name="warning" size={14} /> Necesito tu confirmación</span>
									<strong class="small">{a.summary}</strong>
									{#if a.detail}<span class="tiny muted pend-detail">{a.detail}</span>{/if}
									<div class="row">
										<button class="btn btn-sm" onclick={() => act(a, 'cancel')}>Cancelar</button>
										<button class="btn btn-sm btn-dark" onclick={() => act(a, 'confirm')}>Confirmar</button>
									</div>
								{:else}
									<span class="ic" class:ok={a.status === 'done'}><Icon name={a.status === 'failed' ? 'warning' : icon(a.tool)} size={16} /></span>
									<div class="info">
										<strong class="small">{a.summary}</strong>
										{#if a.detail}<span class="tiny muted mono">{a.detail}</span>{/if}
										{#if a.status === 'cancelled'}<span class="tiny muted">Cancelado</span>{/if}
										{#if a.status === 'undone'}<span class="tiny muted">Deshecho</span>{/if}
									</div>
									{#if a.undoable}
										<button class="undo" onclick={() => act(a, 'undo')}>Deshacer</button>
									{/if}
								{/if}
							</div>
						{/each}
					</div>
				{/if}
			{/each}
			{#if rec === 'sending'}
				<div class="bubble user ghost"><Icon name="mic" size={13} /> Transcribiendo…</div>
			{/if}
			{#if busy}
				{#if live && (live.steps.length || live.todos || live.now)}
					<div class="livesteps">
						<StepsPanel progress={live} live seconds={waited} />
						<div class="liveacts tiny muted">
							{#if waited >= 90}<span>Puedes cerrar el panel: la respuesta te espera aquí.</span>{/if}
							{#if stoppable}<button class="stop" onclick={stopJob} disabled={stopping}>{stopping ? 'Parando…' : 'Parar'}</button>{/if}
						</div>
					</div>
				{:else}
					<div class="typing" aria-label="Pensando"><span></span><span></span><span></span></div>
					{#if waited >= 8}
						<span class="tiny muted working">Trabajando · {Math.floor(waited / 60)}:{String(waited % 60).padStart(2, '0')}{waited >= 90 ? ' · puedes cerrar el panel, la respuesta te espera aquí' : ''}</span>
					{/if}
				{/if}
			{/if}
		</div>

		<footer>
			{#if messages.length === 0 && rec === 'idle' && mode === 'dash' && !attach.length}
				<div class="suggest">
					{#each suggestions as s}
						<button class="pill" onclick={() => send(s)}>{s}</button>
					{/each}
				</div>
			{/if}
			{#if rec === 'rec' || rec === 'starting'}
				<div class="recbar" role="group" aria-label="Grabando nota de voz">
					<button type="button" class="rb cancel" onclick={() => stopRec(false)} aria-label="Descartar"><Icon name="trash" size={18} /></button>
					<span class="recdot"></span>
					<span class="mono rtime">{clock(secs)}</span>
					<div class="wave" aria-hidden="true">
						{#each levels as l}<i style="transform: scaleY({0.12 + l * 0.88})"></i>{/each}
					</div>
					<button type="button" class="send" onclick={() => stopRec(true)} aria-label="Enviar nota de voz" disabled={rec !== 'rec'}>
						<Icon name="send" size={18} stroke={2.2} />
					</button>
				</div>
			{:else}
				{#if attach.length}
					<div class="attach" aria-label="Archivos para mandar">
						{#each attach as a (a.key)}
							<span class="achip" class:err={a.status === 'err'} title={a.error ?? a.name}>
								<Icon name={a.status === 'err' ? 'warning' : 'file'} size={14} />
								<span class="fn" translate="no">{a.name}</span>
								<span class="fs">{a.status === 'up' ? 'subiendo…' : a.status === 'err' ? a.error : kb(a.size)}</span>
								<button type="button" onclick={() => unattach(a.key)} aria-label="Quitar {a.name}"><Icon name="close" size={12} /></button>
							</span>
						{/each}
					</div>
				{/if}
				<form
					class="composer"
					onsubmit={(e) => {
						e.preventDefault();
						send();
					}}
				>
					<input type="file" multiple hidden bind:this={picker} onchange={(e) => {
						addFiles(e.currentTarget.files);
						e.currentTarget.value = '';
					}} />
					<button type="button" class="clip" onclick={() => picker?.click()} aria-label="Adjuntar archivos" title="Adjuntar PDF, imágenes o documentos (hasta 20 MB cada uno)" disabled={busy}>
						<Icon name="clip" size={19} />
					</button>
					<label class="sr-only" for="ask">Mensaje para Claude</label>
					<textarea id="ask" rows="1" bind:this={field} bind:value={input} onkeydown={onKey} onpaste={onPaste} placeholder={ready.length ? '¿Qué hago con esto?' : mode === 'plain' ? 'Pregunta lo que quieras…' : 'Pídele algo a Claude…'}></textarea>
					{#if voice && !input.trim() && !ready.length}
						<button type="button" class="send mic" onclick={startRec} disabled={busy || rec !== 'idle'} aria-label="Grabar nota de voz">
							<Icon name="mic" size={19} stroke={2} />
						</button>
					{:else}
						<button class="send" disabled={busy || uploading || (!input.trim() && !ready.length)} aria-label="Enviar">
							<Icon name="send" size={18} stroke={2.2} />
						</button>
					{/if}
				</form>
			{/if}
		</footer>
		{/if}
	</aside>
{/if}

<style>
	.scrim {
		position: fixed;
		inset: 0;
		background: rgb(14 15 18 / 0.28);
		backdrop-filter: blur(2px);
		border: 0;
		z-index: 60;
		animation: fade 0.2s ease;
	}
	.panel {
		position: fixed;
		top: 16px;
		right: 16px;
		bottom: 16px;
		width: min(460px, calc(100vw - 32px));
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: var(--radius-xl);
		box-shadow: var(--shadow-pop);
		z-index: 61;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		animation: slide 0.28s cubic-bezier(0.2, 0.9, 0.3, 1);
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 18px 18px 14px;
		border-bottom: 1px solid var(--line-soft);
	}
	.who {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.who div {
		display: flex;
		flex-direction: column;
	}
	.logo {
		width: 40px;
		height: 40px;
		border-radius: 12px;
		background: var(--hero);
		display: grid;
		place-items: center;
	}
	.logo span {
		width: 12px;
		height: 12px;
		border-radius: 4px;
		background: var(--accent);
	}
	.logo.plain {
		background: transparent;
		border: 1.5px dashed var(--line);
	}
	.logo.plain span {
		background: var(--muted-2, var(--muted));
	}
	.modes {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		flex-wrap: wrap;
		padding: 10px 18px;
		border-bottom: 1px solid var(--line-soft);
	}
	.seg,
	.models {
		display: inline-flex;
		gap: 2px;
		padding: 3px;
		border-radius: 99px;
		background: var(--chip);
	}
	.seg button,
	.models button {
		border: 0;
		background: none;
		font: inherit;
		font-size: 12.5px;
		color: var(--muted);
		padding: 5px 11px;
		border-radius: 99px;
		cursor: pointer;
	}
	.models button {
		padding: 4px 9px;
		font-size: 12px;
	}
	.seg button[aria-selected='true'],
	.models button[aria-pressed='true'] {
		background: var(--card);
		color: var(--ink);
		font-weight: 600;
		box-shadow: 0 1px 2px rgb(0 0 0 / 0.08);
	}
	.seg button:disabled {
		cursor: default;
		opacity: 0.5;
	}
	.copy {
		align-self: flex-start;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		border: 0;
		background: none;
		color: var(--muted);
		font: inherit;
		font-size: 12px;
		padding: 2px 0;
		cursor: pointer;
	}
	.copy:hover {
		color: var(--ink);
	}
	.md :global(p) {
		margin: 0 0 8px;
	}
	.md :global(p:last-child) {
		margin-bottom: 0;
	}
	.md :global(h3),
	.md :global(h4),
	.md :global(h5),
	.md :global(h6) {
		margin: 12px 0 6px;
		font-size: 14.5px;
		font-weight: 600;
	}
	.md :global(h3) {
		font-size: 16px;
	}
	.md :global(ul),
	.md :global(ol) {
		margin: 0 0 8px;
		padding-left: 20px;
	}
	.md :global(li) {
		margin: 2px 0;
	}
	.md :global(li.sub) {
		margin-left: 16px;
	}
	.md :global(code) {
		font-family: var(--font-mono);
		font-size: 12.5px;
		background: var(--chip);
		padding: 1px 5px;
		border-radius: 5px;
	}
	.md :global(pre) {
		margin: 0 0 8px;
		padding: 10px 12px;
		border-radius: 12px;
		background: var(--hero);
		color: var(--hero-ink);
		overflow-x: auto;
	}
	.md :global(pre code) {
		background: none;
		padding: 0;
		color: inherit;
		white-space: pre;
	}
	.md :global(.md-table) {
		overflow-x: auto;
		margin: 0 0 8px;
	}
	.md :global(table) {
		border-collapse: collapse;
		font-size: 13px;
	}
	.md :global(th),
	.md :global(td) {
		border: 1px solid var(--line);
		padding: 5px 9px;
		text-align: left;
		vertical-align: top;
	}
	.md :global(th) {
		background: var(--chip);
	}
	.md :global(blockquote) {
		margin: 0 0 8px;
		padding-left: 10px;
		border-left: 3px solid var(--line);
		color: var(--muted);
	}
	.md :global(hr) {
		border: 0;
		border-top: 1px solid var(--line);
		margin: 10px 0;
	}
	.md :global(a) {
		color: var(--link);
	}
	.head-actions {
		display: flex;
		gap: 8px;
		align-items: center;
	}
	.close {
		width: 40px;
		height: 40px;
	}
	.scroll {
		flex: 1;
		overflow-y: auto;
		padding: 20px;
		display: flex;
		flex-direction: column;
		gap: 14px;
		background: var(--card-2);
		overscroll-behavior: contain;
	}
	.empty {
		margin: auto 0;
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 8px;
	}
	.hello {
		font-size: 34px;
		line-height: 1.05;
		margin: 0;
	}
	.empty p {
		margin: 0;
	}
	.bubble.user {
		align-self: flex-end;
		max-width: 84%;
		background: var(--hero);
		color: var(--hero-ink);
		border-radius: 20px 20px 6px 20px;
		padding: 11px 15px;
		font-size: 14px;
		white-space: pre-wrap;
		word-break: break-word;
	}
	.reply {
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: 94%;
	}
	.text {
		font-size: 14px;
		line-height: 1.55;
	}
	.action {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 16px;
		padding: 12px 12px 12px 14px;
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.pend-detail {
		display: block;
		overflow-wrap: anywhere;
		white-space: pre-line;
	}
	.action.pending {
		flex-direction: column;
		align-items: stretch;
		gap: 10px;
		border: 1.5px solid var(--ink);
	}
	.action.dim {
		opacity: 0.55;
	}
	.action.failed {
		border-color: var(--danger);
	}
	.warn {
		display: inline-flex;
		gap: 6px;
		align-items: center;
		font-size: 12px;
		font-weight: 600;
		color: var(--danger-ink);
	}
	.row {
		display: flex;
		gap: 8px;
	}
	.row .btn {
		flex: 1;
		border-radius: 12px;
		height: 42px;
	}
	.ic {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		background: var(--chip);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.ic.ok {
		background: var(--accent);
		color: var(--on-accent);
	}
	.info {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.undo {
		border: 0;
		background: transparent;
		color: var(--link);
		font-size: 12px;
		padding: 8px;
	}
	.typing {
		display: flex;
		gap: 5px;
		padding: 6px 2px;
	}
	.typing span {
		width: 7px;
		height: 7px;
		border-radius: 9px;
		background: var(--muted-2);
		animation: blink 1s infinite ease-in-out;
	}
	.typing span:nth-child(2) {
		animation-delay: 0.15s;
	}
	.typing span:nth-child(3) {
		animation-delay: 0.3s;
	}
	footer {
		padding: 12px 14px calc(14px + env(safe-area-inset-bottom));
		border-top: 1px solid var(--line-soft);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.suggest {
		display: flex;
		gap: 6px;
		flex-wrap: wrap;
	}
	.suggest .pill {
		font-size: 12px;
	}
	.composer {
		display: flex;
		align-items: flex-end;
		gap: 8px;
		background: var(--chip);
		border-radius: 18px;
		padding: 6px 6px 6px 16px;
	}
	textarea {
		flex: 1;
		border: 0;
		outline: 0;
		background: transparent;
		resize: none;
		font-size: 15px;
		line-height: 1.4;
		padding: 10px 0;
		max-height: 140px;
		field-sizing: content;
	}
	.send {
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: 14px;
		background: var(--hero);
		color: var(--accent);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.composer:has(.clip) {
		padding-left: 6px;
	}
	.clip {
		width: 40px;
		height: 44px;
		border: 0;
		background: transparent;
		color: var(--muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
		border-radius: 12px;
	}
	.clip:hover:not(:disabled) {
		color: var(--ink);
		background: var(--card);
	}
	.attach {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.achip,
	.fchip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 100%;
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 12px;
		padding: 6px 8px 6px 10px;
		font-size: 12.5px;
		color: var(--ink);
		text-decoration: none;
	}
	.achip.err {
		border-color: var(--danger-ink);
		color: var(--danger-ink);
	}
	.fn {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 180px;
		font-weight: 500;
	}
	.fs {
		color: var(--muted);
		white-space: nowrap;
	}
	.achip button {
		border: 0;
		background: none;
		color: inherit;
		display: grid;
		place-items: center;
		padding: 2px;
		opacity: 0.6;
	}
	.ufiles {
		align-self: flex-end;
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 6px;
		max-width: 84%;
	}
	.thumb img {
		display: block;
		max-height: 140px;
		max-width: 220px;
		border-radius: 14px;
		border: 1px solid var(--line);
		object-fit: cover;
	}
	.outfile {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 16px;
		overflow: hidden;
	}
	.outfile .preview img {
		display: block;
		width: 100%;
		max-height: 260px;
		object-fit: contain;
		background: var(--chip);
	}
	.of-row {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 12px;
	}
	.of-ic {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		background: var(--chip);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.of-info {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	.of-info strong {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.of-row .btn {
		flex-shrink: 0;
		gap: 4px;
	}
	.livesteps {
		display: grid;
		gap: 6px;
		max-width: 92%;
	}
	.liveacts {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 0 2px;
	}
	.stop {
		margin-left: auto;
		border: 1px solid var(--line);
		background: var(--card);
		color: var(--ink);
		border-radius: 999px;
		padding: 4px 12px;
		font: inherit;
		font-size: 12px;
		cursor: pointer;
	}
	.msteps {
		margin-bottom: 8px;
	}
	.working {
		margin-top: -4px;
	}
	.dropzone {
		position: absolute;
		inset: 8px;
		z-index: 5;
		border: 2px dashed var(--ink);
		border-radius: 22px;
		background: color-mix(in srgb, var(--bg) 88%, transparent);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 10px;
		font-size: 14px;
		font-weight: 600;
		pointer-events: none;
	}
	.hist {
		gap: 4px;
	}
	.hsearch {
		margin-bottom: 8px;
		flex-shrink: 0;
	}
	.hempty {
		text-align: center;
		padding: 24px 0;
	}
	.hgroup {
		font-size: 11.5px;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		margin: 10px 4px 2px;
	}
	.hitem {
		display: flex;
		align-items: center;
		gap: 4px;
		border-radius: 14px;
		flex-shrink: 0;
	}
	.hitem:hover,
	.hitem.current {
		background: var(--chip);
	}
	.hopen {
		flex: 1;
		min-width: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 12px;
		cursor: pointer;
	}
	.ht {
		font-size: 14px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hp {
		font-size: 12.5px;
		color: var(--muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.hm {
		font-size: 11px;
		color: var(--muted);
	}
	.hx {
		opacity: 0;
		flex-shrink: 0;
	}
	.hitem:hover .hx,
	.hx:focus-visible {
		opacity: 1;
	}
	@media (hover: none) {
		.hx {
			opacity: 0.6;
		}
	}
	.hdel {
		display: flex;
		gap: 4px;
		padding-right: 6px;
		flex-shrink: 0;
	}
	.head-actions .btn-sm {
		gap: 5px;
	}
	@media (max-width: 400px) {
		.hl {
			display: none;
		}
	}
	.vtag {
		display: inline-flex;
		vertical-align: -1px;
		margin-right: 6px;
		color: var(--accent);
	}
	.bubble.ghost {
		opacity: 0.6;
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.send.mic {
		background: var(--accent);
		color: var(--on-accent);
	}
	.recbar {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--chip);
		border-radius: 18px;
		padding: 6px;
	}
	.rb {
		width: 44px;
		height: 44px;
		border: 0;
		border-radius: 14px;
		background: transparent;
		color: var(--muted);
		display: grid;
		place-items: center;
		flex-shrink: 0;
	}
	.recdot {
		width: 10px;
		height: 10px;
		border-radius: 9px;
		background: var(--danger);
		animation: pulse 1.2s infinite;
		flex-shrink: 0;
	}
	.rtime {
		font-size: 14px;
		min-width: 38px;
	}
	.wave {
		flex: 1;
		height: 28px;
		display: flex;
		align-items: center;
		gap: 3px;
		min-width: 0;
		overflow: hidden;
	}
	.wave i {
		flex: 1;
		min-width: 2px;
		height: 100%;
		border-radius: 3px;
		background: var(--ink);
		opacity: 0.75;
		transition: transform 0.08s linear;
	}
	@keyframes pulse {
		50% {
			opacity: 0.35;
		}
	}
	@media (max-width: 899px) {
		.panel {
			inset: 0;
			width: 100%;
			border-radius: 0;
			border: 0;
			padding-top: env(safe-area-inset-top);
			animation: none;
		}
		/* iOS hace zoom al enfocar campos de menos de 16 px */
		textarea {
			font-size: 16px;
		}
		:global(.panel.kb) footer {
			padding-bottom: 10px;
		}
	}
	@keyframes slide {
		from {
			transform: translateX(24px);
			opacity: 0;
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	@keyframes blink {
		50% {
			opacity: 0.3;
			transform: translateY(-2px);
		}
	}
</style>
