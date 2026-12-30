<!-- © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md -->
<script lang="ts">
	import TimeField from '#lib/components/TimeField.svelte';
	import DateField from '#lib/components/DateField.svelte';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { tick, untrack } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import TallerCard from '#lib/components/TallerCard.svelte';
	import { api } from '#lib/api.ts';
	import { ui } from '#lib/ui.svelte.ts';
	import { AREA_LABEL, areasFor, daysUntil, dueLabel, SIZE_LABEL, STATUS_LABEL, type ProjectStatus } from '#lib/projects.ts';
	import type { ProjectItem, ProjectReminder } from '#lib/server/projects.ts';

	let { data } = $props();

	async function printProject() {
		try {
			await api('/api/printer', { body: { kind: 'proyecto', project: data.project.id } });
			ui.toast('Ticket enviado a la impresora');
		} catch (e) {
			ui.error(e);
		}
	}
	const p = $derived(data.project);

	// ---- Estado local (se sincroniza al cambiar de proyecto o al recargar datos) ----
	let title = $state('');
	let next = $state('');
	let idea = $state('');
	let steps = $state<ProjectItem[]>([]);
	let phases = $state<ProjectItem[]>([]);
	let log = $state<ProjectItem[]>([]);
	let reminders = $state<ProjectReminder[]>([]);
	let loadedId = 0;

	$effect(() => {
		const d = data;
		const changed = d.project.id !== loadedId;
		loadedId = d.project.id;
		title = d.project.title;
		next = d.project.next_step ?? '';
		// La idea no se pisa mientras escribes
		if (changed || untrack(() => ideaState) !== 'typing') idea = d.project.notes ?? '';
		steps = d.steps;
		phases = d.phases;
		log = d.log;
		reminders = d.reminders;
		if (changed) tick().then(() => grow(ideaEl));
	});

	const done = $derived(steps.filter((s) => s.done).length);
	const pct = $derived(steps.length ? Math.round((done / steps.length) * 100) : 0);

	// ---- Fechas ----
	const DAY = 86400000;
	const madrid = (ms: number) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Europe/Madrid' }).format(ms);
	function ago(ms: number) {
		const d = Math.round((new Date(madrid(Date.now())).getTime() - new Date(madrid(ms)).getTime()) / DAY);
		if (d <= 0) return 'hoy';
		if (d === 1) return 'ayer';
		if (d < 14) return `hace ${d} días`;
		if (d < 60) return `hace ${Math.round(d / 7)} semanas`;
		return `hace ${Math.round(d / 30)} meses`;
	}
	const dayLabel = (ms: number) => {
		const a = ago(ms);
		if (a === 'hoy' || a === 'ayer') return a[0].toUpperCase() + a.slice(1);
		return new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(ms);
	};
	const hhmm = (ms: number) => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(ms);
	const logDays = $derived.by(() => {
		const out: { key: string; label: string; items: ProjectItem[] }[] = [];
		for (const it of log) {
			const key = madrid(it.created_at);
			const last = out.at(-1);
			if (last?.key === key) last.items.push(it);
			else out.push({ key, label: dayLabel(it.created_at), items: [it] });
		}
		return out;
	});
	const when = $derived(
		p.status === 'progress' && p.started_at
			? `Empezado ${ago(p.started_at)}`
			: p.status === 'done' && p.done_at
				? `Terminado ${ago(p.done_at)}`
				: p.status === 'waiting'
					? `Parado ${ago(p.updated_at)}`
					: `Apuntado ${ago(p.created_at)}`
	);
	const host = $derived.by(() => {
		try {
			return p.link ? new URL(p.link).host.replace(/^www\./, '') : '';
		} catch {
			return '';
		}
	});

	// ---- Proyecto ----
	async function patch(fields: Record<string, unknown>) {
		await api('/api/projects', { method: 'PATCH', body: { id: p.id, ...fields } });
	}

	async function saveTitle() {
		const t = title.trim();
		if (!t) {
			title = p.title;
			return;
		}
		if (t === p.title) return;
		try {
			await patch({ title: t });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			title = p.title;
		}
	}

	async function saveNext() {
		const n = next.trim();
		if (n === (p.next_step ?? '')) return;
		try {
			await patch({ next_step: n });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function move(status: ProjectStatus) {
		try {
			await patch({ status });
			ui.toast(status === 'progress' ? `A por ello: ${p.title}` : status === 'done' ? `Terminado: ${p.title}` : `${p.title} → ${STATUS_LABEL[status].toLowerCase()}`);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	const enterBlur = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
	};

	let titleEl: HTMLTextAreaElement | undefined = $state();
	$effect(() => {
		// El título hace salto de línea si es largo (en el móvil sobre todo)
		void title;
		tick().then(() => grow(titleEl));
	});

	// ---- La idea: se guarda sola mientras escribes ----
	let ideaEl: HTMLTextAreaElement | undefined = $state();
	let ideaState = $state<'idle' | 'typing' | 'saving' | 'saved' | 'error'>('idle');
	let ideaTimer: ReturnType<typeof setTimeout> | null = null;

	function grow(el?: HTMLTextAreaElement) {
		if (!el) return;
		el.style.height = 'auto';
		el.style.height = `${el.scrollHeight}px`;
	}

	function onIdea() {
		grow(ideaEl);
		ideaState = 'typing';
		if (ideaTimer) clearTimeout(ideaTimer);
		ideaTimer = setTimeout(saveIdea, 900);
	}

	async function saveIdea() {
		if (ideaTimer) clearTimeout(ideaTimer);
		ideaTimer = null;
		if (ideaState !== 'typing') return;
		ideaState = 'saving';
		try {
			await patch({ notes: idea });
			ideaState = 'saved';
		} catch (e) {
			ideaState = 'error';
			ui.error(e);
		}
	}

	beforeNavigate(() => {
		if (ideaState === 'typing') saveIdea();
	});

	// ---- Pasos ----
	let newStep = $state('');
	let editing = $state<number | null>(null);
	let editText = $state('');

	async function addStep(e: SubmitEvent) {
		e.preventDefault();
		const text = newStep.trim();
		if (!text) return;
		newStep = '';
		try {
			const it = await api<ProjectItem>(`/api/projects/${p.id}/items`, { body: { kind: 'step', text } });
			steps = [...steps, it];
		} catch (err) {
			newStep = text;
			ui.error(err);
		}
	}

	// ---- Fases ----------------------------------------------------------------------------
	const byPhases = $derived(p.mode === 'phases');
	/** Paso nuevo en una fase (un campo por fase) */
	let phaseDraft = $state<Record<number, string>>({});
	let newPhase = $state('');
	/** Fases completadas plegadas (se despliegan al pulsar) */
	let openPhase = $state<Record<number, boolean>>({});
	let editingPhase = $state<number | null>(null);
	let phaseText = $state('');
	const phaseSteps = (id: number) => steps.filter((x) => x.phase_id === id);
	const orphanSteps = $derived(byPhases ? steps.filter((x) => !phases.some((ph) => ph.id === x.phase_id)) : []);
	const currentPhase = $derived(phases.find((ph) => !ph.done) ?? null);

	async function setMode(mode: 'simple' | 'phases') {
		if (mode === p.mode) return;
		try {
			await patch({ mode });
			await invalidateAll();
			ui.toast(mode === 'phases' ? 'Ahora va por fases' : 'Ahora es una lista de pasos (las fases se guardan por si vuelves)');
		} catch (e) {
			ui.error(e);
		}
	}

	async function addPhaseStep(e: SubmitEvent, ph: ProjectItem) {
		e.preventDefault();
		const text = (phaseDraft[ph.id] ?? '').trim();
		if (!text) return;
		phaseDraft[ph.id] = '';
		try {
			const it = await api<ProjectItem>(`/api/projects/${p.id}/items`, { body: { kind: 'step', text, phase_id: ph.id } });
			steps = [...steps, it];
			if (ph.done) await invalidateAll();
		} catch (err) {
			phaseDraft[ph.id] = text;
			ui.error(err);
		}
	}

	async function addPhase(e: SubmitEvent) {
		e.preventDefault();
		const text = newPhase.trim();
		if (!text) return;
		newPhase = '';
		try {
			const it = await api<ProjectItem>(`/api/projects/${p.id}/items`, { body: { kind: 'phase', text } });
			phases = [...phases, it];
			await invalidateAll();
		} catch (err) {
			newPhase = text;
			ui.error(err);
		}
	}

	async function startPhaseEdit(ph: ProjectItem) {
		editingPhase = ph.id;
		phaseText = ph.text;
		await tick();
		(document.getElementById(`ph-${ph.id}`) as HTMLInputElement | null)?.focus();
	}

	async function savePhase(ph: ProjectItem) {
		if (editingPhase !== ph.id) return;
		editingPhase = null;
		const text = phaseText.trim();
		if (!text || text === ph.text) return;
		phases = phases.map((x) => (x.id === ph.id ? { ...x, text } : x));
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: ph.id, text } });
		} catch (e) {
			phases = phases.map((x) => (x.id === ph.id ? { ...x, text: ph.text } : x));
			ui.error(e);
		}
	}

	async function togglePhase(ph: ProjectItem) {
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: ph.id, done: !ph.done } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function movePhase(ph: ProjectItem, dir: -1 | 1) {
		const i = phases.findIndex((x) => x.id === ph.id);
		const j = i + dir;
		if (j < 0 || j >= phases.length) return;
		const other = phases[j];
		const a = other.position;
		const b = ph.position === other.position ? other.position + dir * 0.5 : ph.position;
		const list = [...phases];
		list[i] = { ...other, position: b };
		list[j] = { ...ph, position: a };
		phases = list;
		try {
			await Promise.all([
				api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: ph.id, position: a } }),
				api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: other.id, position: b } })
			]);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			await invalidateAll();
		}
	}

	async function removePhase(ph: ProjectItem) {
		const n = phaseSteps(ph.id).length;
		if (n && !confirm(`¿Quitar la fase «${ph.text}»? Sus ${n} pasos no se borran: pasan a la fase de al lado.`)) return;
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'DELETE', body: { item_id: ph.id } });
			await invalidateAll();
			ui.toast(n ? `Fase quitada: ${n === 1 ? 'su paso pasa' : `sus ${n} pasos pasan`} a la fase de al lado` : 'Fase quitada');
		} catch (e) {
			ui.error(e);
		}
	}

	async function moveToPhase(s: ProjectItem, phaseId: number) {
		if (!phaseId || phaseId === s.phase_id) return;
		steps = steps.map((x) => (x.id === s.id ? { ...x, phase_id: phaseId } : x));
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: s.id, phase_id: phaseId } });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
			await invalidateAll();
		}
	}

	async function toggle(s: ProjectItem) {
		const was = s.done;
		steps = steps.map((x) => (x.id === s.id ? { ...x, done: !was } : x));
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: s.id, done: !was } });
			if (!was && steps.length && steps.every((x) => x.done) && p.status !== 'done') ui.toast('¡Todos los pasos hechos! Márcalo como terminado cuando quieras');
			// El paso hecho entra (o sale) del diario
			await invalidateAll();
		} catch (e) {
			steps = steps.map((x) => (x.id === s.id ? { ...x, done: was } : x));
			ui.error(e);
		}
	}

	async function startEdit(s: ProjectItem) {
		editing = s.id;
		editText = s.text;
		await tick();
		(document.getElementById(`st-${s.id}`) as HTMLInputElement | null)?.focus();
	}

	async function saveEdit(s: ProjectItem) {
		if (editing !== s.id) return;
		editing = null;
		const text = editText.trim();
		if (!text || text === s.text) return;
		steps = steps.map((x) => (x.id === s.id ? { ...x, text } : x));
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: s.id, text } });
		} catch (e) {
			steps = steps.map((x) => (x.id === s.id ? { ...x, text: s.text } : x));
			ui.error(e);
		}
	}

	async function removeStep(s: ProjectItem) {
		steps = steps.filter((x) => x.id !== s.id);
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'DELETE', body: { item_id: s.id } });
		} catch (e) {
			steps = [...steps, s].sort((a, b) => a.position - b.position);
			ui.error(e);
		}
	}

	async function moveStep(s: ProjectItem, dir: -1 | 1) {
		// Por fases, se mueve dentro de su fase
		const group = byPhases ? steps.filter((x) => x.phase_id === s.phase_id) : steps;
		const gi = group.findIndex((x) => x.id === s.id);
		// Con los hechos ocultos, se salta a los que no se ven
		let gj = gi + dir;
		while (!showDone && gj >= 0 && gj < group.length && group[gj].done) gj += dir;
		if (gj < 0 || gj >= group.length) return;
		const other = group[gj];
		const i = steps.findIndex((x) => x.id === s.id);
		const j = steps.findIndex((x) => x.id === other.id);
		const list = [...steps];
		list[i] = { ...other, position: s.position };
		list[j] = { ...s, position: other.position };
		// Si tenían la misma posición, las separamos
		if (s.position === other.position) list[j].position = other.position + dir * 0.5;
		steps = list;
		try {
			await Promise.all([
				api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: s.id, position: list[j].position } }),
				api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: other.id, position: list[i].position } })
			]);
		} catch (e) {
			ui.error(e);
			await invalidateAll();
		}
	}

	// ---- Fechas de los pasos (un único selector de fecha para todos) ----
	let dueInput: HTMLInputElement | undefined = $state();
	let dueFor = $state<number | null>(null);
	const today = new Date();
	const tone = (date: string) => {
		const n = daysUntil(date, today);
		return n < 0 ? 'late' : n <= 2 ? 'soon' : n <= 7 ? 'week' : '';
	};
	const fullDate = (iso: string) => {
		const [y, m, d] = iso.split('-').map(Number);
		return new Date(y, m - 1, d).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
	};

	function pickDue(s: ProjectItem) {
		if (!dueInput) return;
		dueFor = s.id;
		dueInput.value = s.due ?? '';
		try {
			dueInput.showPicker();
		} catch {
			dueInput.focus();
			dueInput.click();
		}
	}

	async function setDue(value: string) {
		const id = dueFor;
		dueFor = null;
		const s = steps.find((x) => x.id === id) ?? phases.find((x) => x.id === id);
		if (!s) return;
		const due = value || null;
		if (due === s.due) return;
		if (s.kind === 'phase') phases = phases.map((x) => (x.id === s.id ? { ...x, due } : x));
		else steps = steps.map((x) => (x.id === s.id ? { ...x, due } : x));
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: s.id, due } });
			ui.toast(due ? `Para ${fullDate(due)}` : 'Fecha quitada');
			await invalidateAll();
		} catch (e) {
			steps = steps.map((x) => (x.id === s.id ? { ...x, due: s.due } : x));
			ui.error(e);
		}
	}

	// Personal → Uni → Trabajo → Personal
	const areas = $derived(areasFor(data.features));
	const nextArea = $derived(areas[(areas.indexOf(p.area) + 1) % areas.length] ?? 'personal');
	async function clearFollow() {
		try {
			await api(`/api/projects/${p.id}/followup`, { method: 'DELETE', body: {} });
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	async function toggleArea() {
		const area = nextArea;
		try {
			await patch({ area });
			ui.toast(`Ahora está en ${AREA_LABEL[area]}`);
			await invalidateAll();
		} catch (e) {
			ui.error(e);
		}
	}

	// ---- Avisos ----
	const localDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
	const plusDays = (n: number) => {
		const d = new Date();
		d.setDate(d.getDate() + n);
		return localDate(d);
	};
	/** El próximo día de la semana (0 = lunes), nunca hoy */
	const nextWeekday = (wd: number) => {
		const cur = (new Date().getDay() + 6) % 7;
		return plusDays(((wd - cur + 6) % 7) + 1);
	};
	const QUICK = [
		{ label: 'Esta tarde', date: () => plusDays(0), time: '18:00', hide: () => new Date().getHours() >= 17 },
		{ label: 'Mañana', date: () => plusDays(1), time: '09:00' },
		{ label: 'El lunes', date: () => nextWeekday(0), time: '09:00' },
		{ label: 'En una semana', date: () => plusDays(7), time: '09:00' }
	];
	// Sin repetidos (si mañana es lunes, «El lunes» sobra)
	const quick = QUICK.filter((q) => !q.hide?.()).filter((q, i, all) => all.findIndex((o) => o.date() === q.date() && o.time === q.time) === i);
	// Aviso de cada paso: se pone desde el propio paso (campana); los del proyecto en general
	// (los que pone Claude sin paso) salen aparte, debajo de los pasos
	let remFor = $state<number | null>(null);
	let rDate = $state(plusDays(1));
	let rTime = $state('09:00');
	let rCall = $state(false);
	let rBusy = $state(false);
	const rPending = $derived(reminders.filter((r) => r.status === 'pending'));
	const looseRems = $derived(rPending.filter((r) => !r.item_id));
	const stepRem = (s: ProjectItem) => rPending.find((r) => r.item_id === s.id) ?? null;

	// Pasos hechos ocultos (los proyectos que van avanzando acumulan muchos)
	let showDone = $state(false);
	const visibleSteps = $derived(showDone ? steps : steps.filter((s) => !s.done));

	function openRem(s: ProjectItem) {
		if (remFor === s.id) {
			remFor = null;
			return;
		}
		const r = stepRem(s);
		if (r) {
			const d = new Date(r.at);
			rDate = localDate(d);
			rTime = hhmm(r.at);
			rCall = r.call;
		} else {
			rDate = s.due && s.due >= plusDays(0) ? s.due : plusDays(1);
			rTime = '09:00';
			rCall = false;
		}
		remFor = s.id;
	}

	const whenAt = (ms: number) => {
		const d = new Date(ms);
		const n = daysUntil(localDate(d), new Date());
		const day = n === 0 ? 'Hoy' : n === 1 ? 'Mañana' : d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
		return `${day} · ${hhmm(ms)}`;
	};

	async function saveStepRem(e: SubmitEvent, s: ProjectItem) {
		e.preventDefault();
		if (rBusy) return;
		rBusy = true;
		try {
			// Cambiar = quitar el que había y poner el nuevo
			const old = stepRem(s);
			if (old) await api(`/api/projects/${p.id}/reminders`, { method: 'DELETE', body: { reminder_id: old.id } });
			const r = await api<ProjectReminder>(`/api/projects/${p.id}/reminders`, {
				body: { date: rDate, time: rTime, call: rCall, item_id: s.id }
			});
			reminders = [...reminders.filter((x) => x.id !== old?.id), r];
			remFor = null;
			ui.toast(`${rCall ? 'Te llamo' : 'Te aviso'} ${whenAt(r.at).toLowerCase().replace(' · ', ' a las ')}`);
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			rBusy = false;
		}
	}

	async function removeReminder(r: ProjectReminder) {
		reminders = reminders.filter((x) => x.id !== r.id);
		if (remFor === r.item_id) remFor = null;
		try {
			await api(`/api/projects/${p.id}/reminders`, { method: 'DELETE', body: { reminder_id: r.id } });
			ui.toast('Aviso quitado');
			await invalidateAll();
		} catch (e) {
			reminders = [...reminders, r];
			ui.error(e);
		}
	}

	// ---- Diario ----
	let entry = $state('');
	let entryEl: HTMLTextAreaElement | undefined = $state();
	let posting = $state(false);
	let confirmDel = $state<number | null>(null);

	async function addEntry(e?: SubmitEvent) {
		e?.preventDefault();
		const text = entry.trim();
		if (!text || posting) return;
		posting = true;
		try {
			const it = await api<ProjectItem>(`/api/projects/${p.id}/items`, { body: { kind: 'log', text } });
			log = [it, ...log];
			entry = '';
			await tick();
			grow(entryEl);
		} catch (err) {
			ui.error(err);
		} finally {
			posting = false;
		}
	}

	function entryKey(e: KeyboardEvent) {
		if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
			e.preventDefault();
			addEntry();
		}
	}

	// Cambiar fecha y hora: de un apunte (pulsando su hora) o de todo un día (pulsando la fecha)
	let editAt = $state<{ id: number; date: string; time: string } | null>(null);
	let editDay = $state<{ key: string; date: string } | null>(null);
	let movingAt = $state(false);
	const todayKey = () => madrid(Date.now());
	const sortLog = (l: ProjectItem[]) => l.sort((a, b) => b.created_at - a.created_at || b.id - a.id);

	function openAt(it: ProjectItem) {
		editDay = null;
		editAt = editAt?.id === it.id ? null : { id: it.id, date: madrid(it.created_at), time: hhmm(it.created_at) };
	}

	function openDay(key: string) {
		editAt = null;
		editDay = editDay?.key === key ? null : { key, date: key };
	}

	async function moveEntry(id: number, date: string, time: string) {
		const it = await api<ProjectItem>(`/api/projects/${p.id}/items`, { method: 'PATCH', body: { item_id: id, at: { date, time } } });
		log = sortLog(log.map((x) => (x.id === id ? it : x)));
		return it;
	}

	async function saveAt(e: SubmitEvent) {
		e.preventDefault();
		if (!editAt || movingAt) return;
		movingAt = true;
		try {
			await moveEntry(editAt.id, editAt.date, editAt.time);
			editAt = null;
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			movingAt = false;
		}
	}

	async function saveDay(e: SubmitEvent) {
		e.preventDefault();
		if (!editDay || movingAt) return;
		const { key, date } = editDay;
		if (date === key) return void (editDay = null);
		movingAt = true;
		const items = log.filter((x) => madrid(x.created_at) === key);
		try {
			for (const it of items) await moveEntry(it.id, date, hhmm(it.created_at));
			editDay = null;
			ui.toast(items.length === 1 ? 'Apunte movido' : `${items.length} apuntes movidos`);
			await invalidateAll();
		} catch (err) {
			ui.error(err);
		} finally {
			movingAt = false;
		}
	}

	function editKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			editAt = null;
			editDay = null;
		}
	}

	async function removeEntry(it: ProjectItem) {
		if (confirmDel !== it.id) {
			confirmDel = it.id;
			setTimeout(() => confirmDel === it.id && (confirmDel = null), 4000);
			return;
		}
		confirmDel = null;
		log = log.filter((x) => x.id !== it.id);
		try {
			await api(`/api/projects/${p.id}/items`, { method: 'DELETE', body: { item_id: it.id } });
		} catch (e) {
			log = [...log, it].sort((a, b) => b.created_at - a.created_at);
			ui.error(e);
		}
	}
</script>

{#snippet stepRow(s: ProjectItem, i: number)}
	{@const rem = stepRem(s)}
	<li class:done={s.done}>
		<button class="tick" onclick={() => toggle(s)} aria-pressed={s.done} aria-label={s.done ? `Desmarcar «${s.text}»` : `Marcar «${s.text}»`}>
			{#if s.done}<Icon name="check" size={13} />{/if}
		</button>
		{#if editing === s.id}
			<input
				id="st-{s.id}"
				class="st-edit"
				bind:value={editText}
				onblur={() => saveEdit(s)}
				onkeydown={(e) => {
					if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
					if (e.key === 'Escape') editing = null;
				}}
				maxlength="300"
			/>
		{:else}
			<button class="st-t" onclick={() => startEdit(s)} title="Editar"><span translate="no">{s.text}</span></button>
		{/if}
		{#if (s.due || rem) && editing !== s.id}
			<span class="st-meta">
				{#if s.due}
					<button class="st-due {s.done ? '' : tone(s.due)}" onclick={() => pickDue(s)} title="Para el {fullDate(s.due)} (cambiar)">{dueLabel(s.due, today)}</button>
				{/if}
				{#if rem}
					<button class="st-rem" class:open={remFor === s.id} onclick={() => openRem(s)} title="{rem.call ? 'Te llamo' : 'Te aviso'} {whenAt(rem.at).toLowerCase()} (cambiar)">
						<Icon name={rem.call ? 'phone' : 'bell'} size={11} />{whenAt(rem.at)}
					</button>
				{/if}
			</span>
		{/if}
		<span class="st-acts">
			{#if !s.due}
				<button class="mini" onclick={() => pickDue(s)} aria-label="Ponerle fecha a «{s.text}»" title="Ponerle fecha"><Icon name="calendar" size={13} /></button>
			{/if}
			{#if !rem && !s.done}
				<button class="mini" onclick={() => openRem(s)} aria-label="Ponerle un aviso a «{s.text}»" title="Avisarme o llamarme"><Icon name="bell" size={13} /></button>
			{/if}
			{#if byPhases && phases.length > 1}
				<select class="mini-sel" aria-label="Mover «{s.text}» a otra fase" title="Mover a otra fase" value={s.phase_id ?? ''} onchange={(e) => moveToPhase(s, Number(e.currentTarget.value))}>
					{#if !s.phase_id}<option value="">Sin fase</option>{/if}
					{#each phases as ph, k (ph.id)}<option value={ph.id}>Fase {k + 1}: {ph.text}</option>{/each}
				</select>
			{/if}
			<button class="mini" onclick={() => moveStep(s, -1)} disabled={i === 0} aria-label="Subir"><Icon name="arrow-up" size={13} /></button>
			<button class="mini" onclick={() => removeStep(s)} aria-label="Quitar paso"><Icon name="close" size={13} /></button>
		</span>
	</li>
	{#if remFor === s.id}
		<li class="rem-li">
			<form class="rem-edit" onsubmit={(e) => saveStepRem(e, s)}>
				<div class="quick">
					{#each quick as q}
						<button
							type="button"
							class="pill"
							aria-pressed={rDate === q.date() && rTime === q.time}
							onclick={() => {
								rDate = q.date();
								rTime = q.time;
							}}>{q.label}</button
						>
					{/each}
				</div>
				<div class="r-row">
					<label class="sr-only" for="r-date-{s.id}">Día</label>
					<DateField id="r-date-{s.id}" class="input mono" bind:value={rDate} min={plusDays(0)} required />
					<label class="sr-only" for="r-time-{s.id}">Hora</label>
					<TimeField id="r-time-{s.id}" class="input mono" bind:value={rTime} required />
				</div>
				<div class="r-row end">
					{#if data.canCall}
						<label class="inline small"><input type="checkbox" class="check" bind:checked={rCall} /> Llámame</label>
					{/if}
					{#if rem}
						<button type="button" class="btn btn-sm btn-ghost" onclick={() => removeReminder(rem)}>Quitar aviso</button>
					{:else}
						<button type="button" class="btn btn-sm btn-soft" onclick={() => (remFor = null)}>Cancelar</button>
					{/if}
					<button class="btn btn-sm btn-dark" disabled={rBusy || !rDate || !rTime}>
						<Icon name={rCall ? 'phone' : 'bell'} size={14} />{rem ? 'Cambiar' : rCall ? 'Llamarme' : 'Avisarme'}
					</button>
				</div>
				{#if !data.canNotify && !rCall}
					<p class="tiny muted">Ahora mismo no te llegaría: activa Telegram o Home Assistant en Ajustes › Avisos.</p>
				{/if}
			</form>
		</li>
	{/if}
{/snippet}


<svelte:head><title>{p.title} · Proyectos</title></svelte:head>

<svelte:window
	onresize={() => {
		grow(titleEl);
		grow(ideaEl);
	}}
	onkeydown={(e) => (editAt || editDay) && editKey(e)}
/>

<a class="back" href="/proyectos?area={p.area}"><Icon name="back" size={14} />Proyectos{p.area === 'uni' ? ' · Uni' : ''}</a>

<!-- Selector de fecha compartido por todos los pasos -->
<input class="due-picker" type="date" bind:this={dueInput} onchange={(e) => setDue(e.currentTarget.value)} tabindex="-1" aria-hidden="true" />

<header class="ph">
	<div class="ph-main">
		<div class="ph-meta">
			<span class="chip st-{p.status}"><i class="d"></i>{STATUS_LABEL[p.status]}</span>
			<button class="chip area" onclick={toggleArea} title="Cambiar a {AREA_LABEL[nextArea]}">{AREA_LABEL[p.area]}</button>
			{#if p.due_date}
				<button class="chip due {p.status === 'done' ? '' : tone(p.due_date)}" onclick={() => (ui.projectDialog = { mode: 'edit', project: p })} title="Cambiar la fecha de entrega">
					<Icon name="calendar" size={13} />Entrega {dueLabel(p.due_date, today)}
				</button>
			{/if}
			<span class="when">{when}</span>
		</div>
		<label class="sr-only" for="pj-t">Nombre del proyecto</label>
		<textarea
			id="pj-t"
			class="title serif"
			rows="1"
			bind:this={titleEl}
			bind:value={title}
			oninput={() => grow(titleEl)}
			onblur={saveTitle}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					(e.currentTarget as HTMLTextAreaElement).blur();
				}
			}}
			maxlength="120"
		></textarea>
		{#if p.follow_note && p.status !== 'done'}
			<p class="follow">
				<Icon name="phone" size={13} />
				<span>Dijiste: <span translate="no">«{p.follow_note}»</span>{#if p.follow_until && p.follow_until > today.toLocaleDateString('sv-SE')}{` · no te lo recuerdo hasta ${dueLabel(p.follow_until, today)}`}{/if}</span>
				<button class="follow-x" onclick={clearFollow} title="Olvidar esto y volver a recordármelo">Quitar</button>
			</p>
		{/if}
		{#if p.size || p.tags.length || p.link}
			<div class="tags">
				{#if p.size}<span class="size">{SIZE_LABEL[p.size]}</span>{/if}
				{#each p.tags as t}<span class="tag mono">#{t}</span>{/each}
				{#if p.link}
					<a class="link" href={p.link} target="_blank" rel="noopener noreferrer"><Icon name="link" size={13} />{host}</a>
				{/if}
			</div>
		{/if}
	</div>
	<div class="ph-acts">
		{#if p.status === 'idea'}
			<button class="btn btn-dark" onclick={() => move('progress')}><Icon name="play" size={15} />Empezar</button>
		{:else if p.status === 'progress'}
			<button class="btn btn-soft" onclick={() => move('waiting')}><Icon name="pause" size={15} />Esperando</button>
			<button class="btn btn-dark" onclick={() => move('done')}><Icon name="check" size={15} />Terminado</button>
		{:else if p.status === 'waiting'}
			<button class="btn btn-dark" onclick={() => move('progress')}><Icon name="play" size={15} />Retomar</button>
		{:else}
			<button class="btn btn-soft" onclick={() => move('progress')}><Icon name="undo" size={15} />Reabrir</button>
		{/if}
		{#if data.canPrint}
			<button class="btn btn-soft btn-icon" onclick={printProject} aria-label="Imprimir los pasos pendientes" title="Imprimir los pasos pendientes">
				<Icon name="printer" size={16} />
			</button>
		{/if}
		<button class="btn btn-soft btn-icon" onclick={() => (ui.projectDialog = { mode: 'edit', project: p })} aria-label="Editar detalles" title="Tamaño, etiquetas, enlace…">
			<Icon name="edit" size={16} />
		</button>
	</div>
</header>

<section class="hero card-hero" aria-label="Progreso">
	<div class="prog">
		{#if steps.length}
			<span class="pct serif">{pct}<small>%</small></span>
			<div class="prog-txt">
				<span class="prog-n">{done} de {steps.length} {steps.length === 1 ? 'paso' : 'pasos'}</span>
				<div class="bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progreso"><span style="width: {pct}%"></span></div>
				{#if byPhases && phases.length}
					<span class="prog-phase">
						{#if currentPhase}Fase {phases.indexOf(currentPhase) + 1} de {phases.length} · <span translate="no">{currentPhase.text}</span>{:else}Todas las fases completadas{/if}
					</span>
				{/if}
			</div>
		{:else}
			<div class="prog-txt">
				<span class="prog-n">Sin pasos todavía</span>
				<span class="prog-hint">Divídelo en pasos y aquí verás cómo avanzas.</span>
			</div>
		{/if}
	</div>
	<div class="nx">
		<label for="pj-next" class="nx-l">Siguiente paso</label>
		<div class="nx-in">
			<Icon name={p.status === 'waiting' ? 'clock' : 'arrow'} size={16} />
			<input id="pj-next" bind:value={next} onblur={saveNext} onkeydown={enterBlur} maxlength="200" placeholder={p.status === 'waiting' ? '¿Qué estás esperando?' : '¿Qué toca ahora?'} autocomplete="off" />
		</div>
	</div>
</section>

{#if data.idea}
	<TallerCard idea={data.idea} steps={data.ideaSteps} canCall={data.canCall} canTelegram={data.canTelegram} />
{/if}

<div class="grid">
	<section class="card idea" aria-labelledby="h-idea">
		<div class="card-head">
			<h2 id="h-idea" class="card-title">La idea</h2>
			<span class="save small" class:err={ideaState === 'error'} aria-live="polite">
				{#if ideaState === 'saving'}Guardando…{:else if ideaState === 'saved'}<Icon name="check" size={13} />Guardado{:else if ideaState === 'error'}No se ha guardado{/if}
			</span>
		</div>
		<label class="sr-only" for="pj-idea">La idea</label>
		<textarea
			id="pj-idea"
			bind:this={ideaEl}
			bind:value={idea}
			oninput={onIdea}
			onblur={saveIdea}
			rows="8"
			maxlength="20000"
			placeholder={'Desarrolla la idea: qué quieres conseguir, cómo lo vas a hacer, materiales, dudas, enlaces…'}
		></textarea>
	</section>

	<div class="side">
		<section class="card" aria-labelledby="h-steps">
			<div class="card-head">
				<h2 id="h-steps" class="card-title">{byPhases ? 'Fases' : 'Pasos'}</h2>
				<span class="seg-mode" role="group" aria-label="Cómo va el proyecto">
					<button class:on={!byPhases} aria-pressed={!byPhases} onclick={() => setMode('simple')}>Simple</button>
					<button class:on={byPhases} aria-pressed={byPhases} onclick={() => setMode('phases')}>Por fases</button>
				</span>
				{#if steps.length}<span class="count mono">{done}/{steps.length}</span>{/if}
			</div>
			{#if byPhases}
				<ol class="phases">
					{#each phases as ph, k (ph.id)}
						{@const list = phaseSteps(ph.id)}
						{@const shown = showDone ? list : list.filter((x) => !x.done)}
						{@const pd = list.filter((x) => x.done).length}
						{@const folded = ph.done && !openPhase[ph.id]}
						<li class="phase" class:cur={currentPhase?.id === ph.id} class:pdone={ph.done}>
							<div class="ph-head">
								<button
									class="ph-num"
									class:done={ph.done}
									onclick={() => (list.length ? (openPhase[ph.id] = !openPhase[ph.id]) : togglePhase(ph))}
									title={list.length ? (ph.done ? 'Completada (ver sus pasos)' : 'Se completa al marcar todos sus pasos') : ph.done ? 'Desmarcar' : 'Marcar como completada'}
									aria-label={list.length ? `Fase ${k + 1}` : ph.done ? `Desmarcar la fase ${k + 1}` : `Completar la fase ${k + 1}`}
								>
									{#if ph.done}<Icon name="check" size={13} />{:else}{k + 1}{/if}
								</button>
								{#if editingPhase === ph.id}
									<input
										id="ph-{ph.id}"
										class="st-edit ph-edit"
										bind:value={phaseText}
										onblur={() => savePhase(ph)}
										onkeydown={(e) => {
											if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
											if (e.key === 'Escape') editingPhase = null;
										}}
										maxlength="120"
									/>
								{:else}
									<button class="ph-t" onclick={() => startPhaseEdit(ph)} title="Cambiar el nombre"><span translate="no">{ph.text}</span></button>
								{/if}
								{#if list.length}<span class="ph-n mono">{pd}/{list.length}</span>{/if}
								{#if ph.due && editingPhase !== ph.id}
									<button class="st-due {ph.done ? '' : tone(ph.due)}" onclick={() => pickDue(ph)} title="Para el {fullDate(ph.due)} (cambiar)">{dueLabel(ph.due, today)}</button>
								{/if}
								<span class="st-acts">
									{#if !ph.due}<button class="mini" onclick={() => pickDue(ph)} aria-label="Ponerle fecha a la fase" title="Ponerle fecha"><Icon name="calendar" size={13} /></button>{/if}
									<button class="mini" onclick={() => movePhase(ph, -1)} disabled={k === 0} aria-label="Subir la fase"><Icon name="arrow-up" size={13} /></button>
									<button class="mini" onclick={() => removePhase(ph)} aria-label="Quitar la fase"><Icon name="close" size={13} /></button>
								</span>
							</div>
							{#if list.length && !folded}
								<div class="ph-bar"><span style="width: {Math.round((pd / list.length) * 100)}%"></span></div>
							{/if}
							{#if !folded}
								{#if shown.length}
									<ul class="steps">
										{#each shown as s, i (s.id)}
											{@render stepRow(s, i)}
										{/each}
									</ul>
								{:else if list.length && !ph.done}
									<p class="tiny muted ph-empty">Los pendientes están hechos.</p>
								{/if}
								{#if !ph.done || openPhase[ph.id]}
									<form class="add ph-add" onsubmit={(e) => addPhaseStep(e, ph)}>
										<Icon name="plus" size={14} />
										<label class="sr-only" for="ph-step-{ph.id}">Paso nuevo en la fase {k + 1}</label>
										<input id="ph-step-{ph.id}" bind:value={phaseDraft[ph.id]} placeholder="Añadir un paso a esta fase…" maxlength="300" autocomplete="off" />
									</form>
								{/if}
							{/if}
						</li>
					{/each}
				</ol>
				{#if orphanSteps.length}
					<p class="tiny muted">Sin fase</p>
					<ul class="steps">
						{#each orphanSteps.filter((x) => showDone || !x.done) as s, i (s.id)}
							{@render stepRow(s, i)}
						{/each}
					</ul>
				{/if}
			{:else if visibleSteps.length}
				<ul class="steps">
					{#each visibleSteps as s, i (s.id)}
						{@render stepRow(s, i)}
					{/each}
				</ul>
			{:else if steps.length}
				<p class="small muted all-done">Todos los pasos hechos.</p>
			{/if}
			{#if done}
				<button class="show-done" onclick={() => (showDone = !showDone)} aria-expanded={showDone}>
					{showDone ? 'Ocultar los hechos' : `Mostrar ${done} ${done === 1 ? 'hecho' : 'hechos'}`}
				</button>
			{/if}
			{#if looseRems.length}
				<ul class="rems loose" aria-label="Avisos del proyecto">
					{#each looseRems as r (r.id)}
						<li>
							<span class="r-ic"><Icon name={r.call ? 'phone' : 'bell'} size={14} /></span>
							<span class="r-txt">
								<span class="r-when mono">{whenAt(r.at)}</span>
								<span class="r-t" translate="no">{r.text}</span>
							</span>
							<button class="mini" onclick={() => removeReminder(r)} aria-label="Quitar aviso"><Icon name="close" size={13} /></button>
						</li>
					{/each}
				</ul>
			{/if}
			{#if byPhases}
				<form class="add" onsubmit={addPhase}>
					<Icon name="plus" size={16} />
					<label class="sr-only" for="pj-phase">Nueva fase</label>
					<input id="pj-phase" bind:value={newPhase} placeholder="Añadir una fase…" maxlength="120" autocomplete="off" />
				</form>
			{:else}
				<form class="add" onsubmit={addStep}>
					<Icon name="plus" size={16} />
					<label class="sr-only" for="pj-step">Nuevo paso</label>
					<input id="pj-step" bind:value={newStep} placeholder="Añadir un paso…" maxlength="300" autocomplete="off" />
				</form>
			{/if}
		</section>

		<section class="card" aria-labelledby="h-log">
			<div class="card-head">
				<h2 id="h-log" class="card-title">Diario</h2>
				{#if p.last_log_at}<span class="small muted">Último avance {ago(p.last_log_at)}</span>{/if}
			</div>
			<form class="composer" onsubmit={addEntry}>
				<label class="sr-only" for="pj-entry">Nuevo avance</label>
				<textarea
					id="pj-entry"
					bind:this={entryEl}
					bind:value={entry}
					oninput={() => grow(entryEl)}
					onkeydown={entryKey}
					rows="2"
					maxlength="4000"
					placeholder="¿Qué has avanzado? Ideas, problemas, lo que has aprendido…"
				></textarea>
				<div class="composer-row">
					<span class="tiny muted hint">⌘/Ctrl + Enter</span>
					<button class="btn btn-sm btn-dark" disabled={!entry.trim() || posting}>Apuntar</button>
				</div>
			</form>
			{#if logDays.length}
				<ol class="timeline">
					{#each logDays as d (d.key)}
						<li class="day">
							<button
								class="day-l"
								class:open={editDay?.key === d.key}
								onclick={() => openDay(d.key)}
								aria-expanded={editDay?.key === d.key}
								title={d.items.length === 1 ? 'Cambiar la fecha' : `Mover los ${d.items.length} apuntes de este día a otra fecha`}>{d.label}</button
							>
							{#if editDay?.key === d.key}
								<!-- svelte-ignore a11y_autofocus -->
								<form class="when-edit" onsubmit={saveDay}>
									<label class="sr-only" for="day-{d.key}">Nueva fecha</label>
									<DateField id="day-{d.key}" class="input" bind:value={editDay.date} max={todayKey()} required autofocus />
									<span class="tiny muted">{d.items.length === 1 ? 'Mantiene la hora' : `Mueve los ${d.items.length} apuntes, con sus horas`}</span>
									<div class="when-b">
										<button type="button" class="btn btn-sm btn-soft" onclick={() => (editDay = null)}>Cancelar</button>
										<button class="btn btn-sm btn-dark" disabled={movingAt || !editDay.date}>{movingAt ? 'Moviendo…' : 'Guardar'}</button>
									</div>
								</form>
							{/if}
							<ul>
								{#each d.items as it (it.id)}
									<li class="entry">
										<button
											class="e-time mono"
											class:open={editAt?.id === it.id}
											onclick={() => openAt(it)}
											aria-expanded={editAt?.id === it.id}
											aria-label="Cambiar fecha y hora ({hhmm(it.created_at)})"
											title="Cambiar fecha y hora">{hhmm(it.created_at)}</button
										>
										<p class="e-text" translate="no">{it.text}</p>
										<button class="mini del" class:confirm={confirmDel === it.id} onclick={() => removeEntry(it)} aria-label="Borrar apunte">
											{#if confirmDel === it.id}¿Borrar?{:else}<Icon name="close" size={13} />{/if}
										</button>
									</li>
									{#if editAt?.id === it.id}
										<li class="when-li">
											<!-- svelte-ignore a11y_autofocus -->
											<form class="when-edit" onsubmit={saveAt}>
												<label class="sr-only" for="at-d-{it.id}">Fecha</label>
												<DateField id="at-d-{it.id}" class="input" bind:value={editAt.date} max={todayKey()} required autofocus />
												<label class="sr-only" for="at-t-{it.id}">Hora</label>
												<TimeField id="at-t-{it.id}" class="input time" bind:value={editAt.time} required />
												<div class="when-b">
													<button type="button" class="btn btn-sm btn-soft" onclick={() => (editAt = null)}>Cancelar</button>
													<button class="btn btn-sm btn-dark" disabled={movingAt || !editAt.date || !editAt.time}>{movingAt ? 'Guardando…' : 'Guardar'}</button>
												</div>
											</form>
										</li>
									{/if}
								{/each}
							</ul>
						</li>
					{/each}
				</ol>
			{:else}
				<p class="empty small muted">Aquí irán tus avances con su fecha. También se lo puedes contar a Claude: «apunta en este proyecto que ya he pedido los sensores».</p>
			{/if}
		</section>
	</div>
</div>

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		text-decoration: none;
		color: var(--muted);
		font-size: 13px;
		align-self: flex-start;
	}
	.back:hover {
		color: var(--ink);
	}
	.ph {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 20px;
	}
	.ph-main {
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-width: 0;
		flex: 1;
	}
	.ph-meta {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px 10px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		height: 28px;
		padding: 0 12px;
		border-radius: 99px;
		background: var(--card);
		border: 1px solid var(--line);
		font-size: 12.5px;
		font-weight: 600;
	}
	.d {
		width: 8px;
		height: 8px;
		border-radius: 9px;
		background: var(--st);
	}
	.st-idea {
		--st: var(--muted-2);
	}
	.st-progress {
		--st: var(--accent);
	}
	.st-progress .d {
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.1);
	}
	.st-waiting {
		--st: #f2a33c;
	}
	.st-done {
		--st: var(--ok);
	}
	.when {
		font-size: 13px;
		color: var(--muted);
	}
	.title {
		width: 100%;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--ink);
		font-size: 52px;
		line-height: 1.05;
		padding: 0;
		margin: 0;
		border-radius: 10px;
		resize: none;
		overflow: hidden;
		display: block;
	}
	.title:hover {
		background: color-mix(in srgb, var(--card) 60%, transparent);
	}
	.title:focus {
		background: var(--card);
		box-shadow: 0 0 0 6px var(--card);
	}
	.follow {
		margin: 6px 0 0;
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		font-size: 13px;
		color: var(--muted);
	}
	.follow-x {
		border: 0;
		background: transparent;
		color: var(--muted);
		text-decoration: underline;
		font-size: 12px;
		padding: 0;
		cursor: pointer;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.size,
	.tag,
	.link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 12px;
		padding: 4px 10px;
		border-radius: 99px;
		background: var(--card);
		border: 1px solid var(--line-soft);
		color: var(--muted);
		text-decoration: none;
	}
	.size {
		font-weight: 600;
		color: var(--ink);
	}
	.link:hover {
		color: var(--ink);
	}
	.ph-acts {
		display: flex;
		gap: 8px;
		flex-shrink: 0;
	}
	/* Sobre el fondo de la página, los botones suaves van en blanco */
	.ph-acts .btn-soft {
		background: var(--card);
		border: 1px solid var(--line);
	}
	.ph-acts .btn-soft:hover {
		border-color: var(--ink);
	}

	/* ---- Progreso ---- */
	.hero {
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		gap: 32px;
		align-items: center;
		padding: 26px 30px;
	}
	.prog {
		display: flex;
		align-items: center;
		gap: 20px;
		min-width: 0;
	}
	.pct {
		font-size: 64px;
		line-height: 0.9;
		color: var(--hero-ink);
	}
	.pct small {
		font-size: 30px;
		color: var(--hero-muted);
	}
	.prog-txt {
		display: flex;
		flex-direction: column;
		gap: 10px;
		flex: 1;
		min-width: 0;
	}
	.prog-n {
		font-size: 15px;
		font-weight: 600;
		color: var(--hero-ink);
	}
	.prog-hint {
		font-size: 13px;
		color: var(--hero-muted);
		margin-top: -4px;
	}
	.bar {
		height: 8px;
		border-radius: 99px;
		background: var(--hero-chip);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: 99px;
		background: var(--accent);
		transition: width 0.4s cubic-bezier(0.2, 0.8, 0.2, 1);
	}
	.nx {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
	}
	.nx-l {
		font-size: 12px;
		color: var(--hero-muted);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.nx-in {
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--hero-chip);
		border-radius: 16px;
		padding: 0 14px;
		color: var(--accent);
	}
	.nx-in input {
		flex: 1;
		min-width: 0;
		height: 48px;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--hero-ink);
		font: inherit;
		font-size: 15px;
	}
	.nx-in input::placeholder {
		color: var(--hero-muted);
	}
	.nx-in:focus-within {
		box-shadow: 0 0 0 2px var(--accent);
	}

	/* ---- Rejilla ---- */
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 16px;
		min-width: 0;
	}
	.card-head {
		margin-bottom: 12px;
	}

	/* ---- La idea ---- */
	.idea {
		position: sticky;
		top: 20px;
	}
	.idea textarea {
		width: 100%;
		min-height: 320px;
		border: 0;
		outline: 0;
		resize: none;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 16px;
		line-height: 1.65;
		padding: 0;
		overflow: hidden;
	}
	.idea textarea::placeholder {
		color: var(--muted-2);
	}
	.save {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--muted-2);
		min-height: 18px;
	}
	.save.err {
		color: var(--danger);
	}

	/* ---- Pasos ---- */
	.count {
		font-size: 13px;
		color: var(--muted);
	}
	.steps {
		list-style: none;
		margin: 0 0 6px;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	/* El texto se queda con el ancho; si no cabe con las fechas al lado, las fechas bajan a otra línea */
	.steps li {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: 10px;
		min-height: 44px;
		border-bottom: 1px solid var(--line-soft);
	}
	.st-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-left: auto;
		padding: 4px 0;
	}
	.tick {
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		flex-shrink: 0;
		border-radius: 99px;
		border: 1.5px solid var(--dash);
		background: transparent;
		color: var(--on-accent);
		padding: 0;
		transition:
			background 0.15s,
			border-color 0.15s;
	}
	.tick:hover {
		border-color: var(--ink);
	}
	.done .tick {
		background: var(--accent);
		border-color: var(--accent);
	}
	.st-t {
		all: unset;
		flex: 1 1 14em;
		min-width: 0;
		font-size: 14.5px;
		line-height: 1.4;
		padding: 10px 0;
		cursor: text;
		overflow-wrap: anywhere;
	}
	.done .st-t {
		color: var(--muted-2);
		text-decoration: line-through;
		text-decoration-color: var(--dash);
	}
	.st-edit {
		flex: 1 1 14em;
		min-width: 0;
		font: inherit;
		font-size: 14.5px;
		height: 36px;
		border: 0;
		outline: 0;
		border-radius: 10px;
		background: var(--chip);
		color: var(--ink);
		padding: 0 10px;
		margin: 4px 0;
	}
	.st-acts {
		display: flex;
		gap: 2px;
		opacity: 0;
		transition: opacity 0.15s;
	}
	.steps li:hover .st-acts,
	.steps li:focus-within .st-acts {
		opacity: 1;
	}
	/* Con ratón, los botones del paso flotan encima a la derecha al pasar por él: no le quitan sitio al texto */
	@media (hover: hover) {
		.steps li > .st-acts,
		.ph-head > .st-acts {
			position: absolute;
			right: 0;
			top: 50%;
			transform: translateY(-50%);
			padding: 2px;
			border-radius: 99px;
			background: var(--card);
			box-shadow:
				0 0 0 1px var(--line-soft),
				-16px 0 14px var(--card);
			pointer-events: none;
		}
		.steps li:hover > .st-acts,
		.steps li:focus-within > .st-acts,
		.ph-head:hover > .st-acts,
		.ph-head:focus-within > .st-acts {
			pointer-events: auto;
		}
	}
	@media (hover: none) {
		.steps li > .st-acts,
		.ph-head > .st-acts {
			margin-left: auto;
		}
	}
	.mini {
		display: inline-grid;
		place-items: center;
		min-width: 28px;
		height: 28px;
		border-radius: 99px;
		border: 0;
		background: transparent;
		color: var(--muted);
		padding: 0;
		font-size: 12px;
		font-weight: 600;
	}
	.mini:hover:not(:disabled) {
		background: var(--chip);
		color: var(--ink);
	}
	.mini:disabled {
		opacity: 0.3;
	}
	.add {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--muted-2);
		padding-left: 4px;
	}
	.add input {
		flex: 1;
		min-width: 0;
		height: 44px;
		border: 0;
		outline: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 14.5px;
	}

	.due-picker {
		position: fixed;
		top: 40%;
		left: 50%;
		width: 1px;
		height: 1px;
		opacity: 0;
		pointer-events: none;
		border: 0;
		padding: 0;
	}
	.chip.area {
		cursor: pointer;
		color: var(--ink);
	}
	.chip.area:hover {
		border-color: var(--ink);
	}
	.chip.due {
		cursor: pointer;
		font-weight: 500;
		color: var(--ink);
	}
	.chip.due.week {
		background: var(--blue-bg);
		color: var(--blue-ink);
		border-color: transparent;
	}
	.chip.due.soon,
	.chip.due.late {
		background: var(--danger-bg);
		color: var(--danger-ink);
		border-color: transparent;
	}
	.st-due {
		flex-shrink: 0;
		border: 0;
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 3px 8px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
		white-space: nowrap;
	}
	.st-due.week {
		background: var(--blue-bg);
		color: var(--blue-ink);
	}
	.st-due.soon,
	.st-due.late {
		background: var(--danger-bg);
		color: var(--danger-ink);
		font-weight: 600;
	}
	.done .st-due {
		opacity: 0.5;
	}

	.st-rem {
		flex-shrink: 0;
		display: inline-flex;
		align-items: center;
		gap: 4px;
		border: 0;
		font-family: var(--font-mono);
		font-size: 11.5px;
		padding: 3px 8px;
		border-radius: 99px;
		background: var(--chip);
		color: var(--muted);
		white-space: nowrap;
	}
	.st-rem.open {
		background: var(--ink);
		color: var(--card);
	}
	.steps li.rem-li {
		display: block;
		min-height: 0;
		border-bottom: 0;
	}
	.rem-edit {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 10px;
		margin: 2px 0 8px;
		border-radius: 14px;
		background: var(--chip);
	}
	.rem-edit :global(.input) {
		background: var(--card);
	}
	.show-done {
		margin: 4px 0 6px;
		padding: 4px 0;
		border: 0;
		background: none;
		font-size: 12.5px;
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.show-done:hover {
		color: var(--ink);
	}
	.all-done {
		margin: 0 0 4px;
	}
	.rems.loose {
		margin-top: 6px;
	}

	/* ---- Avisos ---- */
	.rems {
		list-style: none;
		margin: 0 0 12px;
		padding: 0;
		display: flex;
		flex-direction: column;
	}
	.rems li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 0;
		border-bottom: 1px solid var(--line-soft);
	}
	.r-ic {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 99px;
		background: var(--chip);
		flex-shrink: 0;
	}
	.r-txt {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
		gap: 1px;
	}
	.r-when {
		font-size: 12px;
		color: var(--muted);
	}
	.r-t {
		font-size: 14px;
		overflow-wrap: anywhere;
	}
	.r-form {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.quick {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.r-row {
		display: grid;
		grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
		gap: 8px;
	}
	.r-row.end {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 12px;
		flex-wrap: wrap;
	}
	.r-row.end .inline {
		margin-right: auto;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	/* ---- Diario ---- */
	.composer {
		display: flex;
		flex-direction: column;
		gap: 8px;
		background: var(--chip);
		border-radius: 18px;
		padding: 12px 12px 10px 14px;
	}
	.composer:focus-within {
		box-shadow: 0 0 0 2px var(--ink);
	}
	.composer textarea {
		width: 100%;
		border: 0;
		outline: 0;
		resize: none;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 14.5px;
		line-height: 1.5;
		padding: 0;
		overflow: hidden;
	}
	.composer-row {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 10px;
	}
	.timeline {
		list-style: none;
		margin: 18px 0 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.day {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.day-l {
		align-self: flex-start;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
		background: none;
		border: 0;
		padding: 2px 6px;
		margin-left: -6px;
		border-radius: 7px;
		cursor: pointer;
	}
	.day-l:hover,
	.day-l.open {
		background: var(--chip);
		color: var(--ink);
	}
	.when-li {
		list-style: none;
	}
	.when-edit {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 10px;
		margin: 2px 0 6px;
		border-radius: 14px;
		background: var(--chip);
	}
	.when-edit :global(.input) {
		height: 38px;
		width: auto;
		background: var(--card);
		font-size: 14px;
	}
	.when-edit :global(.time) {
		width: 124px;
	}
	.when-b {
		display: flex;
		gap: 6px;
		margin-left: auto;
	}
	.day-l::first-letter {
		text-transform: uppercase;
	}
	.day ul {
		list-style: none;
		margin: 0;
		padding: 0 0 0 14px;
		border-left: 2px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.entry {
		position: relative;
		display: flex;
		gap: 10px;
		align-items: flex-start;
		padding: 4px 0;
	}
	.entry::before {
		content: '';
		position: absolute;
		left: -19px;
		top: 11px;
		width: 8px;
		height: 8px;
		border-radius: 9px;
		background: var(--card);
		border: 2px solid var(--ink);
	}
	.e-time {
		font-family: var(--font-mono);
		font-size: 12px;
		color: var(--muted-2);
		background: none;
		border: 0;
		padding: 2px 5px;
		margin: 0 -5px;
		border-radius: 6px;
		cursor: pointer;
		flex-shrink: 0;
		line-height: 1.5;
	}
	.e-time:hover,
	.e-time.open {
		background: var(--chip);
		color: var(--ink);
	}
	.e-text {
		margin: 0;
		flex: 1;
		min-width: 0;
		font-size: 14.5px;
		line-height: 1.5;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.del {
		opacity: 0;
		flex-shrink: 0;
		padding: 0 6px;
	}
	.entry:hover .del,
	.del:focus-visible,
	.del.confirm {
		opacity: 1;
	}
	.del.confirm {
		background: var(--danger-bg);
		color: var(--danger-ink);
	}
	.empty {
		margin: 14px 0 0;
		line-height: 1.5;
	}

	@media (hover: none) {
		.st-acts,
		.del {
			opacity: 1;
		}
		.hint {
			display: none;
		}
	}
	@media (max-width: 1100px) {
		.grid {
			grid-template-columns: 1fr;
		}
		.idea {
			position: static;
		}
		.idea textarea {
			min-height: 200px;
		}
	}
	@media (max-width: 899px) {
		.ph {
			flex-direction: column;
			align-items: stretch;
			gap: 14px;
		}
		.title {
			font-size: 38px;
		}
		.ph-acts .btn:not(.btn-icon) {
			flex: 1;
		}
		.hero {
			grid-template-columns: 1fr;
			gap: 20px;
			padding: 22px;
		}
		.pct {
			font-size: 52px;
		}
	}
	.seg-mode {
		display: inline-flex;
		margin-left: auto;
		border: 1px solid var(--line);
		border-radius: 999px;
		padding: 2px;
		gap: 2px;
	}
	.seg-mode button {
		border: 0;
		background: none;
		font: inherit;
		font-size: 12px;
		padding: 3px 10px;
		border-radius: 999px;
		color: var(--muted);
		cursor: pointer;
	}
	.seg-mode button.on {
		background: var(--ink);
		color: var(--bg);
	}
	.prog-phase {
		display: block;
		margin-top: 6px;
		font-size: 13px;
		color: var(--muted);
	}
	.phases {
		list-style: none;
		margin: 0 0 6px;
		padding: 0;
		display: grid;
		gap: 4px;
	}
	.phase {
		min-width: 0;
		padding: 8px 0 6px;
		border-top: 1px solid var(--line);
	}
	.phase:first-child {
		border-top: 0;
		padding-top: 0;
	}
	.ph-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		min-width: 0;
		position: relative;
	}
	.ph-num {
		flex: none;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		border: 1.5px solid var(--line);
		background: none;
		display: grid;
		place-items: center;
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		color: var(--muted);
		cursor: pointer;
	}
	.phase.cur .ph-num {
		border-color: var(--ink);
		color: var(--ink);
	}
	.ph-num.done {
		background: var(--ink);
		border-color: var(--ink);
		color: var(--bg);
	}
	.ph-t {
		flex: 1 1 10em;
		min-width: 0;
		text-align: left;
		background: none;
		border: 0;
		padding: 0;
		font: inherit;
		font-weight: 600;
		font-size: 14px;
		color: var(--ink);
		cursor: text;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.phase.pdone .ph-t {
		color: var(--muted);
	}
	.ph-edit {
		flex: 1;
	}
	.ph-n {
		font-size: 12px;
		color: var(--muted);
	}
	.ph-head:hover .st-acts,
	.ph-head:focus-within .st-acts {
		opacity: 1;
	}
	.ph-bar {
		height: 3px;
		border-radius: 999px;
		background: var(--line);
		margin: 6px 0 2px 32px;
		overflow: hidden;
	}
	.ph-bar span {
		display: block;
		height: 100%;
		background: var(--ink);
	}
	.phase .steps {
		margin-left: 32px;
	}
	.ph-add {
		margin: 2px 0 0 32px;
	}
	.ph-add input {
		font-size: 13px;
	}
	.ph-empty {
		margin: 4px 0 0 32px;
	}
	.mini-sel {
		max-width: 26px;
		height: 26px;
		padding: 0;
		border: 0;
		background: transparent;
		color: transparent;
		cursor: pointer;
		appearance: none;
		background-image: linear-gradient(var(--muted), var(--muted)), linear-gradient(var(--muted), var(--muted)), linear-gradient(var(--muted), var(--muted));
		background-size: 12px 1.5px;
		background-repeat: no-repeat;
		background-position: center 8px, center 12px, center 16px;
		border-radius: 6px;
	}
	.mini-sel:hover {
		background-color: var(--card-2, rgba(127, 127, 127, 0.12));
	}
	.mini-sel option {
		color: var(--ink);
		background: var(--card);
	}
	@media (max-width: 640px) {
		.phase .steps,
		.ph-add,
		.ph-empty {
			margin-left: 0;
		}
		.ph-bar {
			margin-left: 0;
		}
	}
</style>
