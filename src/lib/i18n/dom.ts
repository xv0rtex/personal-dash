// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Traducción de la interfaz en el navegador. La web está escrita en español; con otro idioma
// elegido en Ajustes, este módulo traduce lo que se pinta (textos, placeholders, títulos) con un
// diccionario (en.ts), y sigue traduciendo lo que cambia. Lo que escribes tú (títulos de eventos,
// correos, notas, chats…) no se toca: va marcado con translate="no".
//
// El diccionario tiene textos fijos («Guardar» → «Save») y patrones con huecos
// («Hace {0} días» → «{0} days ago»). Para ver qué falta: node scripts/i18n-extract.mjs

export type Dict = Record<string, string>;

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip'] as const;
// Un SVG con texto que traducir (una gráfica) lleva data-i18n
const SKIP = new Set(['SCRIPT', 'STYLE', 'CODE', 'PRE', 'KBD', 'SVG', 'NOSCRIPT']);

type Pattern = { re: RegExp; out: string; weight: number };
let exact: Dict = {};
let patterns: Pattern[] = [];
const cache = new Map<string, string | null>();
/** Lo que ha puesto este módulo en cada nodo (para no volver a traducirlo) */
const done = new WeakMap<Node, string>();
const missing = new Set<string>();

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(dict: Dict) {
	exact = {};
	patterns = [];
	for (const [k, v] of Object.entries(dict)) {
		if (!/\{\d+\}/.test(k)) {
			exact[k] = v;
			continue;
		}
		const parts = k.split(/\{\d+\}/);
		const weight = parts.join('').length;
		// Los huecos del principio y del final cogen todo; los de en medio, lo justo
		// Un hueco puede venir vacío («Proyectos{0}»), salvo que el patrón sea casi todo hueco
		const hole = weight >= 6 ? '([\\s\\S]*?)' : '([\\s\\S]+?)';
		const re = new RegExp('^' + parts.map(esc).join(hole) + '$');
		patterns.push({ re, out: v, weight });
	}
	patterns.sort((a, b) => b.weight - a.weight);
}

// ---- Fechas: «viernes, 13 de noviembre» → «Friday, 13 November» --------------------------
const DAYS: Dict = { lunes: 'Monday', martes: 'Tuesday', miércoles: 'Wednesday', jueves: 'Thursday', viernes: 'Friday', sábado: 'Saturday', domingo: 'Sunday', lun: 'Mon', mar: 'Tue', mié: 'Wed', jue: 'Thu', vie: 'Fri', sáb: 'Sat', dom: 'Sun' };
const MONTHS: Dict = {
	enero: 'January', febrero: 'February', marzo: 'March', abril: 'April', mayo: 'May', junio: 'June', julio: 'July', agosto: 'August', septiembre: 'September', setiembre: 'September', octubre: 'October', noviembre: 'November', diciembre: 'December',
	ene: 'Jan', feb: 'Feb', mar: 'Mar', abr: 'Apr', may: 'May', jun: 'Jun', jul: 'Jul', ago: 'Aug', sep: 'Sep', sept: 'Sep', oct: 'Oct', nov: 'Nov', dic: 'Dec'
};
const DATE_WORDS: Dict = { de: '', del: '', hoy: 'today', mañana: 'tomorrow', ayer: 'yesterday', a: 'at', las: '', la: '', y: 'and', al: 'to', el: '', h: 'h', min: 'min', s: 's' };
const WORD = /[\p{L}]+/gu;

function dateish(s: string): string | null {
	// «mañana 10:00», «hoy, 18:30»
	const rel = /^(hoy|mañana|ayer)([,\s]+(?:a las\s+)?)(\d{1,2}[:.]\d{2})$/i.exec(s);
	if (rel) return `${DATE_WORDS[rel[1].toLowerCase()]}${rel[2].includes(',') ? ', ' : ' '}${rel[3]}`;
	// Con « · » son varias cosas («mié, 23 dic · 20 min»): cada trozo va por su cuenta
	if (s.includes(' · ')) return null;
	const words = s.match(WORD);
	if (!words || words.length > 8) return null;
	let hit = false;
	for (const w of words) {
		const l = w.toLowerCase();
		if (l in DAYS || l in MONTHS) hit = true;
		else if (!(l in DATE_WORDS)) return null;
	}
	// «mar» y «may» solos podrían ser otra cosa: hace falta un número al lado o más de una palabra de fecha
	if (!hit || (words.length === 1 && words[0].length <= 3 && !/\d/.test(s) && s.trim() !== words[0])) return null;
	const out = s.replace(WORD, (w, at: number) => {
		const l = w.toLowerCase();
		// «mar» es martes y también marzo: es mes si va detrás del día («13 mar», «13 de mar») o
		// delante del año («mar 2027»); si no, es martes («mar 17», «mar, 17 nov»)
		const month = l === 'mar' && (/\d\s*(de\s+)?$/i.test(s.slice(0, at)) || /^\s*\d{4}/.test(s.slice(at + w.length)));
		const t = (month ? MONTHS[l] : DAYS[l]) ?? MONTHS[l] ?? DATE_WORDS[l] ?? w;
		if (!t) return '';
		return w === w.toUpperCase() && w.length > 1 ? t.toUpperCase() : w[0] === w[0].toUpperCase() || l in DAYS || l in MONTHS ? t[0].toUpperCase() + t.slice(1) : t;
	});
	return out.replace(/\s{2,}/g, ' ').replace(/\s+,/g, ',').trim();
}

/** La traducción de un texto, o null si no hay (se deja como está) */
export function tr(text: string): string | null {
	const lead = text.match(/^\s*/)![0];
	const trail = text.match(/\s*$/)![0];
	const core = text.slice(lead.length, text.length - trail.length).replace(/\s+/g, ' ');
	if (!core || !/\p{L}/u.test(core)) return null;
	let out = cache.get(core);
	if (out === undefined) {
		out = lookup(core)?.text ?? null;
		if (cache.size > 5000) cache.clear();
		cache.set(core, out);
	}
	return out === null ? null : lead + out + trail;
}

/** `whole`: no queda ningún trozo sin traducir (o lo que queda es solo números y unidades) */
type Found = { text: string; whole: boolean };

const UNITS = /^(?:h|min|s|d|m|km|kg|g|kB|[KMGT]B|MHz|GHz|W|kWh|°C|EUR|USD|x)$/;
const neutral = (s: string) => (s.match(WORD) ?? []).every((w) => UNITS.test(w));
/** Iniciales de los días sueltas: «X», «L X V» */
const LETTERS: Dict = { L: 'M', M: 'T', X: 'W', J: 'T', V: 'F', S: 'S', D: 'S' };

function lookup(core: string, depth = 0): Found | null {
	const e = exact[core];
	if (e !== undefined) return { text: e, whole: true };
	if (depth > 3 || core.length > 600) return null;
	/** Un trozo suelto: traducido o tal cual */
	const piece = (raw: string): Found => {
		const t = raw.trim();
		return lookup(t, depth + 1) ?? { text: raw, whole: neutral(t) };
	};
	// Vale el primero que lo traduce todo. Si ninguno puede (casi siempre porque lleva algo tuyo
	// dentro: «Borrar «Casa»»), el patrón con más texto fijo.
	let partial: Found | null = null;
	const keep = (f: Found) => {
		partial ??= f;
		return f.whole;
	};
	for (const p of patterns) {
		const m = p.re.exec(core);
		if (!m) continue;
		let whole = true;
		// {0&}: una lista de cosas tuyas («leer, guitarra y correr»); solo cambia la «y»
		const text = p.out.replace(/\{(\d+)(&?)\}/g, (_, i, list) => {
			const hole = m[Number(i) + 1] ?? '';
			if (list) return hole.replace(/ [ye] (?!.* [ye] )/, ' and ');
			const f = piece(hole);
			whole &&= f.whole;
			return f.text;
		});
		if (keep({ text, whole })) return { text, whole };
	}
	const d = dateish(core);
	if (d !== null) return { text: d, whole: true };
	if (/^[LMXJVSD]( [LMXJVSD])*$/.test(core)) return { text: core.replace(/[A-Z]/g, (c) => LETTERS[c]), whole: true };
	// «en 2026», «de 688»
	const small = /^(en|de) (\d[\d.,]*)$/.exec(core);
	if (small) return { text: `${small[1] === 'en' ? 'in' : 'of'} ${small[2]}`, whole: true };
	// «8 de 49», «32 min de 1 h 20 min», «3.961 de 8.000 pasos»
	const of = /^(\d[^·]*?) de (\d[\s\S]*)$/.exec(core);
	if (of && neutral(of[1])) {
		const rest = piece(of[2]);
		const f = { text: `${of[1]} of ${rest.text}`, whole: rest.whole };
		if (keep(f)) return f;
	}
	// «3 hábitos», «12 días»: el número se queda y se traduce lo demás
	const num = /^(\d[\d.,]*)\s+(\S[\s\S]*)$/.exec(core);
	if (num) {
		const rest = lookup(num[2], depth + 1);
		if (rest && keep({ text: `${num[1]} ${rest.text}`, whole: rest.whole })) return { text: `${num[1]} ${rest.text}`, whole: true };
	}
	// «Guardado.», «Con fecha:»: con el mismo signo al final
	const punct = /^([\s\S]*[^\s.,:;!?…])([.,:;!?…]+)$/.exec(core);
	if (punct && depth < 2) {
		const body = lookup(punct[1], depth + 2);
		if (body && keep({ text: body.text + punct[2], whole: body.whole })) return { text: body.text + punct[2], whole: true };
	}
	// «Calendario · Ajustes», «Ajustes › Avisos», «· sin sesión»: cada trozo por su cuenta
	if (core.startsWith('· ')) {
		const rest = lookup(core.slice(2).trim(), depth + 1);
		if (rest && keep({ text: '· ' + rest.text, whole: rest.whole })) return { text: '· ' + rest.text, whole: true };
	}
	for (const sep of [' · ', ' › ']) {
		if (!core.includes(sep)) continue;
		const parts = core.split(sep);
		const out = parts.map((x) => lookup(x.trim(), depth + 1));
		if (out.every((x) => x === null)) continue;
		const f = { text: parts.map((x, i) => out[i]?.text ?? x).join(sep), whole: parts.every((x, i) => out[i]?.whole ?? neutral(x)) };
		if (keep(f)) return f;
	}
	// «jueves, 31 de diciembre: correr»: solo si se entienden las dos partes
	const colon = core.indexOf(': ');
	if (colon > 0) {
		const a = lookup(core.slice(0, colon), depth + 1);
		const b = lookup(core.slice(colon + 2).trim(), depth + 1);
		if (a?.whole && b?.whole) return { text: `${a.text}: ${b.text}`, whole: true };
	}
	return partial;
}

const SPANISH = /[áéíóúñ¿¡]|\b(el|la|los|las|de|que|para|con|una?|sin|más|tus?|ya|está|hay|no)\b/i;

function textNode(n: Text) {
	const v = n.nodeValue ?? '';
	if (!v.trim() || done.get(n) === v) return;
	// Una etiqueta que es solo un mes («mar» en el mapa de hábitos): nunca es un día de la semana
	if (n.parentElement?.hasAttribute('data-month')) {
		const m = MONTHS[v.trim().toLowerCase()];
		if (m) {
			const t = v.replace(v.trim(), m);
			done.set(n, t);
			n.nodeValue = t;
		}
		return;
	}
	// data-i18n-as: la misma palabra con otro sentido («Diario» es el personal o el de un proyecto)
	const t = tr(n.parentElement?.getAttribute('data-i18n-as') ?? v);
	if (t !== null && t !== v) {
		done.set(n, t);
		n.nodeValue = t;
	} else if (t === null && import.meta.env.DEV && SPANISH.test(v) && v.trim().length < 200) missing.add(v.trim().replace(/\s+/g, ' '));
}

function attrs(el: Element) {
	for (const a of ATTRS) {
		const v = el.getAttribute(a);
		if (!v) continue;
		const key = `__i18n_${a}` as const;
		const rec = el as unknown as Record<string, string | undefined>;
		if (rec[key] === v) continue;
		const t = tr(v);
		if (t !== null && t !== v) {
			rec[key] = t;
			el.setAttribute(a, t);
		}
	}
}

// Tampoco el Markdown pintado (.md): es contenido tuyo o de Claude
const skipped = (el: Element | null): boolean => !!el && ((SKIP.has(el.tagName.toUpperCase()) && !el.hasAttribute('data-i18n')) || el.getAttribute('translate') === 'no' || el.classList.contains('md') || (el as HTMLElement).isContentEditable);

function walk(root: Node) {
	if (root.nodeType === Node.TEXT_NODE) {
		const p = root.parentElement;
		if (p && !p.closest('[translate="no"],.md,script,style,code,pre,kbd')) textNode(root as Text);
		return;
	}
	if (root.nodeType !== Node.ELEMENT_NODE) return;
	const el = root as Element;
	if (el.closest('[translate="no"],.md') || skipped(el)) return;
	const w = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
		acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && skipped(n as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
	});
	attrs(el);
	for (let n = w.nextNode(); n; n = w.nextNode()) {
		if (n.nodeType === Node.TEXT_NODE) textNode(n as Text);
		else attrs(n as Element);
	}
}

let started = false;

/** El diccionario con el que traduce `tr` */
export function useDict(dict: Dict) {
	cache.clear();
	compile(dict);
}

/** Empieza a traducir la página con ese diccionario (y lo que vaya cambiando). */
export function startI18n(dict: Dict) {
	if (started || typeof document === 'undefined') return;
	started = true;
	useDict(dict);
	const title = () => {
		const t = tr(document.title);
		if (t !== null && t !== document.title) document.title = t;
	};
	walk(document.body);
	title();
	new MutationObserver((list) => {
		for (const m of list) {
			if (m.type === 'characterData') walk(m.target);
			else if (m.type === 'attributes') m.target.nodeType === Node.ELEMENT_NODE && !(m.target as Element).closest('[translate="no"]') && attrs(m.target as Element);
			else m.addedNodes.forEach(walk);
		}
	}).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS] });
	const head = document.querySelector('title');
	if (head) new MutationObserver(title).observe(head, { childList: true, characterData: true, subtree: true });
	// confirm() y alert() también hablan
	for (const fn of ['confirm', 'alert', 'prompt'] as const) {
		const orig = window[fn].bind(window) as (m?: string, d?: string) => unknown;
		(window as unknown as Record<string, unknown>)[fn] = (m?: string, d?: string) => orig(typeof m === 'string' ? (tr(m) ?? m) : m, d);
	}
	document.documentElement.removeAttribute('data-i18n');
	if (import.meta.env.DEV) (window as unknown as { __i18nMissing: () => string[] }).__i18nMissing = () => [...missing];
}
