// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Búsqueda global (⌘K): proyectos, eventos, correo, archivos, conversaciones, memoria,
// recordatorios, hábitos y páginas de Ajustes. Solo en lo que esté encendido.
import { db } from './db';
import { integrations } from './config';
import { features } from './features';
import { search as filesSearchRaw } from './files';
import { todoLists } from './reminders';
import { uiLang } from './lang';
import { loadDict } from '#lib/i18n/index.ts';
import { addDays, localParts, shortDate } from '#lib/time.ts';

export type Hit = {
	title: string;
	/** Línea de contexto: dónde está o cuándo es */
	sub?: string;
	/** A dónde lleva */
	href?: string;
	/** Una conversación guardada: se abre en el panel de Claude */
	chat?: string;
	icon: string;
};
export type HitGroup = { id: string; label: string; items: Hit[] };

const filesSearch = (q: string) => filesSearchRaw(q, '', 6);
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const like = (q: string) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const cut = (s: string, around: string, n = 90) => {
	const flat = s.replace(/\s+/g, ' ').trim();
	const i = fold(flat).indexOf(fold(around));
	if (i < 0 || flat.length <= n) return flat.slice(0, n);
	const from = Math.max(0, i - 30);
	return (from ? '…' : '') + flat.slice(from, from + n) + (from + n < flat.length ? '…' : '');
};

const PAGES: { title: string; href: string; f?: keyof ReturnType<typeof features>; words?: string; en?: string }[] = [
	{ title: 'Hoy', href: '/' },
	{ title: 'Calendario', href: '/calendario', words: 'agenda eventos semana mes', en: 'schedule events week month' },
	{ title: 'Proyectos', href: '/proyectos', f: 'proyectos', words: 'ideas entregas', en: 'ideas assignments' },
	{ title: 'Objetivos', href: '/objetivos', f: 'habitos', words: 'habitos rachas 2027 metas', en: 'habits streaks' },
	{ title: 'Objetivos › Libros', href: '/objetivos/libros', f: 'habitos', words: 'leer lectura pendientes', en: 'read reading' },
	{ title: 'Objetivos › Pelis', href: '/objetivos/pelis', f: 'habitos', words: 'peliculas cine ver pendientes', en: 'watch movies films' },
	{ title: 'Objetivos › Experiencias', href: '/objetivos/experiencias', f: 'habitos', words: 'planes viajes escapadas algun dia', en: 'plans trips getaways someday' },
	{ title: 'Objetivos › Diario', href: '/objetivos/diario', f: 'habitos', words: 'escribir frase nota', en: 'write journal' },
	{ title: 'Entreno', href: '/entreno', f: 'habitos', words: 'correr carrera running media maraton gym fuerza pesas opengym entrenamiento', en: 'run race half marathon gym strength weights workout' },
	{ title: 'Correo', href: '/correo', f: 'correo', words: 'mail bandeja', en: 'inbox email' },
	{ title: 'Gastos', href: '/gastos', f: 'gastos', words: 'dinero presupuesto', en: 'money budget' },
	{ title: 'Noticias', href: '/noticias', f: 'noticias', words: 'rss titulares', en: 'headlines' },
	{ title: 'Archivos', href: '/archivos', f: 'archivos', words: 'carpeta documentos', en: 'folder documents' },
	{ title: 'Regalos', href: '/regalos', f: 'regalos', words: 'ideas cumpleaños navidad reyes', en: 'birthday christmas' },
	{ title: 'Casa', href: '/casa', words: 'luces homelab servicios proxmox', en: 'lights services' },
	{ title: 'Casa › Discos', href: '/casa/discos', f: 'homelab', words: 'temperatura nvme desgaste ssd escrito salud smart', en: 'temperature wear written health' },
	{ title: 'Repaso semanal', href: '/repaso', words: 'domingo semana resumen', en: 'sunday week summary' },
	{ title: 'Ajustes › Funciones', href: '/ajustes/funciones', words: 'encender apagar modulos', en: 'turn on off modules' },
	{ title: 'Ajustes › Avisos', href: '/ajustes/avisos', words: 'notificaciones telegram silencio historial', en: 'telegram silence quiet hours reminders' },
	{ title: 'Ajustes › TARS', href: '/ajustes/tars', words: 'iniciativa proactivo propuestas insistir pausa preguntas interés', en: 'initiative suggestions pause questions' },
	{ title: 'Ajustes › Traslados', href: '/ajustes/traslados', f: 'traslados', words: 'lugares trayecto salir', en: 'places commute leave' },
	{ title: 'Ajustes › Llamadas', href: '/ajustes/llamadas', f: 'llamadas', words: 'telefono voz buenos dias despertador pendientes', en: 'phone voice wake-up' },
	{ title: 'Ajustes › Memoria', href: '/ajustes/memoria', f: 'memoria', words: 'notas recuerda conversaciones temas olvidar', en: 'notes remember conversations topics forget' },
	{ title: 'Ajustes › Tu Mac', href: '/ajustes/mac', f: 'mac', words: 'syncthing sincronizar', en: 'sync' },
	{ title: 'Ajustes › Correo', href: '/ajustes/correo', f: 'correo', words: 'cuentas imap', en: 'accounts' },
	{ title: 'Ajustes › Universidad', href: '/ajustes/universidad', f: 'uni', words: 'entregas examenes', en: 'assignments exams' },
	{ title: 'Ajustes › Hábitos', href: '/ajustes/habitos', f: 'habitos' },
	{ title: 'Ajustes › Cuentas atrás', href: '/ajustes/cuentas', f: 'cuentas' },
	{ title: 'Ajustes › Fuentes de noticias', href: '/ajustes/noticias', f: 'noticias', words: 'rss feeds' },
	{ title: 'Ajustes › Integraciones y aspecto', href: '/ajustes/integraciones', words: 'google tema color oscuro idioma', en: 'theme color colour dark language' },
	{ title: 'Ajustes › Passkeys y sesión', href: '/ajustes/passkeys', words: 'llave contraseña cerrar sesion', en: 'key password sign out sessions' },
	{ title: 'Ajustes › Apps y tokens', href: '/ajustes/apps', f: 'apps', words: 'api' },
	{ title: 'Ajustes › Consumo', href: '/ajustes/consumo', words: 'uso limites coste grabaciones', en: 'usage limits cost recordings' },
	{ title: 'Ajustes › Diagnóstico', href: '/ajustes/diagnostico', words: 'errores estado comprobar', en: 'errors status check' }
];

// Con la interfaz en inglés, las páginas se encuentran también por su nombre en inglés
const titlesEn = await loadDict('en');
const inEnglish = (title: string) => title.split(' › ').map((x) => titlesEn?.[x] ?? x).join(' › ');

/** Lo que está en la base de datos o en disco: contesta al momento. */
export function searchFast(query: string): HitGroup[] {
	const q = query.trim();
	if (q.length < 2) return [];
	const on = features();
	const fq = fold(q);
	const out: HitGroup[] = [];
	const english = uiLang() === 'en';
	const push = (id: string, label: string, items: Hit[]) => items.length && out.push({ id, label, items });

	push(
		'pages',
		'Ir a',
		PAGES.filter((p) => (!p.f || on[p.f]) && fold(`${p.title} ${p.words ?? ''}${english ? ` ${inEnglish(p.title)} ${p.en ?? ''}` : ''}`).includes(fq))
			.slice(0, 4)
			.map((p) => ({ title: p.title, href: p.href, icon: p.href.startsWith('/ajustes') ? 'sliders' : 'arrow' }))
	);

	if (on.proyectos) {
		const l = like(q);
		const pj = db
			.prepare(
				`SELECT id, title, notes, next_step, status FROM projects
				 WHERE title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\' OR next_step LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\'
				 ORDER BY (title LIKE ? ESCAPE '\\') DESC, updated_at DESC LIMIT 6`
			)
			.all(l, l, l, l, l) as { id: number; title: string; notes: string | null; next_step: string | null; status: string }[];
		const seen = new Set(pj.map((p) => p.id));
		const items = db
			.prepare(
				`SELECT i.project_id, i.kind, i.text, i.done, p.title FROM project_items i JOIN projects p ON p.id = i.project_id
				 WHERE i.text LIKE ? ESCAPE '\\' ORDER BY i.created_at DESC LIMIT 12`
			)
			.all(l) as { project_id: number; kind: string; text: string; done: number; title: string }[];
		const st: Record<string, string> = { idea: 'Idea', progress: 'En marcha', waiting: 'Esperando', done: 'Hecho' };
		push('projects', 'Proyectos', [
			...pj.map((p) => ({
				title: p.title,
				sub: fold(p.title).includes(fq) ? st[p.status] : cut(p.notes && fold(p.notes).includes(fq) ? p.notes : (p.next_step ?? ''), q),
				href: `/proyectos/${p.id}`,
				icon: 'folder'
			})),
			...items
				.filter((i) => !seen.has(i.project_id))
				.slice(0, 5)
				.map((i) => ({ title: cut(i.text, q, 70), sub: `${i.kind === 'step' ? (i.done ? 'Paso hecho' : 'Paso') : 'Diario'} · ${i.title}`, href: `/proyectos/${i.project_id}`, icon: i.kind === 'step' ? 'check' : 'edit' }))
		]);
	}

	if (on.archivos) {
		try {
			const hits = filesSearch(q);
			push(
				'files',
				'Archivos',
				hits.map((e) => ({ title: e.name, sub: e.path.includes('/') ? e.path.slice(0, e.path.lastIndexOf('/')) : 'Dash', href: `/archivos/${e.path.split('/').map(encodeURIComponent).join('/')}`, icon: e.kind === 'dir' ? 'folder' : 'file-text' }))
			);
		} catch {
			/* sin carpeta */
		}
	}

	{
		const l = like(q);
		const chats = db
			.prepare(`SELECT id, title, mode, updated_at, messages FROM chats WHERE title LIKE ? ESCAPE '\\' OR messages LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 5`)
			.all(l, l) as { id: string; title: string; mode: string; updated_at: number; messages: string }[];
		push(
			'chats',
			'Conversaciones con Claude',
			chats.map((c) => {
				let sub = '';
				try {
					const msgs = JSON.parse(c.messages) as { content?: string }[];
					const m = msgs.find((x) => typeof x.content === 'string' && fold(x.content).includes(fq));
					if (m?.content) sub = cut(m.content, q);
				} catch {
					/* mensajes raros */
				}
				return { title: c.title || 'Conversación', sub: sub || shortDate(localParts(new Date(c.updated_at)).date), chat: c.id, icon: 'sparkle' };
			})
		);
	}

	if (on.memoria) {
		const notes = (db.prepare('SELECT id, text FROM notes ORDER BY COALESCE(updated_at, created_at) DESC').all() as { id: number; text: string }[]).filter((n) => fold(n.text).includes(fq)).slice(0, 4);
		push('memory', 'Memoria', notes.map((n) => ({ title: cut(n.text, q, 100), href: '/ajustes/memoria', icon: 'sparkle' })));
	}

	if (on.habitos) {
		const hs = (db.prepare('SELECT id, name FROM habits WHERE archived_at IS NULL').all() as { id: number; name: string }[]).filter((h) => fold(h.name).includes(fq)).slice(0, 3);
		push('habits', 'Hábitos', hs.map((h) => ({ title: h.name, href: '/objetivos', icon: 'habit' })));
	}

	if (on.cuentas) {
		const cs = (db.prepare('SELECT label, date FROM countdowns').all() as { label: string; date: string }[]).filter((c) => fold(c.label).includes(fq)).slice(0, 3);
		push('countdowns', 'Cuentas atrás', cs.map((c) => ({ title: c.label, sub: shortDate(c.date), href: '/ajustes/cuentas', icon: 'clock' })));
	}
	return out;
}

/** Lo que hay que pedir fuera (Google, el correo, Home Assistant): llega un momento después. */
export async function searchSlow(query: string): Promise<HitGroup[]> {
	const q = query.trim();
	if (q.length < 3) return [];
	const on = features();
	const fq = fold(q);
	const within = <T>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);

	const events = (async (): Promise<Hit[]> => {
		if (!integrations.google()) return [];
		const g = await import('./integrations/google');
		if (!g.isConnected()) return [];
		const today = localParts().date;
		const evs = await g.listEvents(addDays(today, -30), addDays(today, 120));
		return evs
			.filter((e) => fold(`${e.title} ${e.location ?? ''} ${e.description ?? ''}`).includes(fq))
			.sort((a, b) => Math.abs(Date.parse(a.start) - Date.now()) - Math.abs(Date.parse(b.start) - Date.now()))
			.slice(0, 6)
			.map((e) => {
				const day = e.allDay ? e.start.slice(0, 10) : localParts(new Date(e.start)).date;
				const lp = e.allDay ? null : localParts(new Date(e.start));
				return {
					title: e.title,
					sub: `${shortDate(day)}${lp ? ` · ${String(lp.hour).padStart(2, '0')}:${String(lp.minute).padStart(2, '0')}` : ''}${e.location ? ` · ${e.location}` : ''}`.slice(0, 90),
					href: `/calendario?d=${day}`,
					icon: 'calendar'
				};
			});
	})();

	const mail = (async (): Promise<Hit[]> => {
		if (!on.correo) return [];
		const m = await import('./mail');
		if (!m.mailEnabled()) return [];
		const r = await m.mailList({ q, limit: 6 });
		return r.items.map((i) => ({ title: i.subject || '(sin asunto)', sub: `${i.from.name || i.from.address} · ${shortDate(localParts(new Date(i.date)).date)}`, href: `/correo?q=${encodeURIComponent(q)}`, icon: 'inbox' }));
	})();

	const todos = (async (): Promise<Hit[]> => {
		if (!on.recordatorios) return [];
		return todoLists()
			.flatMap((l) => l.items.filter((i) => i.status === 'needs_action' && fold(i.summary).includes(fq)).map((i) => ({ title: i.summary, sub: `${l.name}${i.due ? ` · ${shortDate(i.due.slice(0, 10))}` : ''}`, href: '/casa#recordatorios', icon: 'check' })))
			.slice(0, 5);
	})();

	const [e, m, t] = await Promise.all([within(events, 4000, []), within(mail, 6000, []), within(todos, 3000, [])]);
	const out: HitGroup[] = [];
	if (e.length) out.push({ id: 'events', label: 'Calendario', items: e });
	if (t.length) out.push({ id: 'todos', label: 'Recordatorios', items: t });
	if (m.length) out.push({ id: 'mail', label: 'Correo', items: m });
	return out;
}
