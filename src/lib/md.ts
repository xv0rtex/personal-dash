// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Markdown sencillo y seguro para las respuestas de Claude: primero se escapa todo el HTML y
// luego se da formato (títulos, listas, tablas, código, negritas, cursivas y enlaces http).
// En Archivos, además: casillas de tareas («- [ ] …», que se pueden marcar), imágenes y enlaces
// a otros archivos de la carpeta (rutas relativas).

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export type MdOptions = {
	/** Enlace relativo («otra nota.md», «../fotos») → URL, o null para dejarlo como texto */
	link?: (href: string) => string | null;
	/** Imagen («![](foto.jpg)») → URL, o null para no enseñarla */
	image?: (src: string) => string | null;
	/** Casillas de tareas marcables (data-task con su número, en orden) */
	tasks?: boolean;
	/** Vínculos de Obsidian («[[nota]]», «[[nota|texto]]») → URL, o null para dejarlo como texto */
	wiki?: (target: string) => string | null;
};

const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

function inline(s: string, o: MdOptions = {}): string {
	// El código en línea se aparta para que no le toquen las demás reglas
	const codes: string[] = [];
	const keep = (html: string) => `\u0000${codes.push(html) - 1}\u0000`;
	let out = esc(s).replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${c}</code>`));
	if (o.wiki)
		out = out.replace(/!?\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (all, target, label) => {
			const url = o.wiki!(unesc(target).trim());
			const text = (label ?? target.split('#')[0].split('/').pop()).trim();
			return url ? keep(`<a class="wikilink" href="${esc(url)}">${text}</a>`) : keep(`<span class="wikilink broken">${text}</span>`);
		});
	if (o.image)
		out = out.replace(/!\[([^\]\n]*)\]\(([^)\s]+)\)/g, (all, alt, src) => {
			const url = o.image!(unesc(src));
			return url ? keep(`<img src="${esc(url)}" alt="${alt}" loading="lazy">`) : all;
		});
	if (o.link)
		out = out.replace(/\[([^\]\n]+)\]\((?!https?:)([^)\s]+)\)/g, (all, text, href) => {
			const url = o.link!(unesc(href));
			return url ? keep(`<a href="${esc(url)}">${text}</a>`) : all;
		});
	out = out
		.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
		.replace(/~~(.+?)~~/g, '<del>$1</del>')
		.replace(/(^|[^*\w])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1<em>$2</em>')
		.replace(/(^|[^_\w])_(?!\s)([^_\n]+?)_(?!\w)/g, '$1<em>$2</em>')
		.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
		.replace(/(^|[\s(])(https?:\/\/[^\s<)]+[^\s<).,;:!?])/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
	return out.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

const TASK = /^\[( |x|X)\]\s+/;
const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const FENCE = /^\s*```\s*([\w+#.-]*)\s*$/;

/** Marca o desmarca la casilla número n (en el mismo orden en que las pinta markdown()). */
export function toggleTask(src: string, n: number): string {
	const lines = src.split('\n');
	let k = 0;
	for (let i = 0; i < lines.length; i++) {
		if (FENCE.test(lines[i].replace(/\r$/, ''))) {
			while (++i < lines.length && !/^\s*```\s*\r?$/.test(lines[i]));
			continue;
		}
		const line = lines[i].replace(/\r$/, '');
		const m = line.match(LIST);
		if (!m || !TASK.test(m[3])) continue;
		if (k++ === n) {
			const at = line.length - m[3].length + 1;
			const on = m[3][1] !== ' ';
			lines[i] = lines[i].slice(0, at) + (on ? ' ' : 'x') + lines[i].slice(at + 1);
			break;
		}
	}
	return lines.join('\n');
}

const isRow = (l: string) => /^\s*\|.*\|\s*$/.test(l);
const isSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function markdown(src: string, o: MdOptions = {}): string {
	let task = 0;
	const lines = src.replace(/\r\n?/g, '\n').split('\n');
	const html: string[] = [];
	let para: string[] = [];
	const flush = () => {
		if (para.length) html.push(`<p>${para.map((l) => inline(l, o)).join('<br>')}</p>`);
		para = [];
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i];

		// Bloque de código
		const fence = line.match(FENCE);
		if (fence) {
			flush();
			const body: string[] = [];
			while (++i < lines.length && !/^\s*```\s*$/.test(lines[i])) body.push(lines[i]);
			const lang = fence[1] ? ` data-lang="${esc(fence[1])}"` : '';
			html.push(`<pre${lang}><code>${esc(body.join('\n'))}</code></pre>`);
			continue;
		}

		// Tabla
		if (isRow(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
			flush();
			const head = cells(line);
			const rows: string[][] = [];
			i += 2;
			while (i < lines.length && isRow(lines[i])) rows.push(cells(lines[i++]));
			i--;
			html.push(
				`<div class="md-table"><table><thead><tr>${head.map((c) => `<th>${inline(c, o)}</th>`).join('')}</tr></thead><tbody>` +
					rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '', o)}</td>`).join('')}</tr>`).join('') +
					'</tbody></table></div>'
			);
			continue;
		}

		// Títulos
		const h = line.match(/^\s*(#{1,4})\s+(.+?)\s*#*\s*$/);
		if (h) {
			flush();
			const level = Math.min(h[1].length + 2, 6);
			html.push(`<h${level}>${inline(h[2], o)}</h${level}>`);
			continue;
		}

		// Listas (con o sin número)
		const li = line.match(LIST);
		if (li) {
			flush();
			const ordered = /\d/.test(li[2]);
			const items: string[] = [];
			while (i < lines.length) {
				const m = lines[i].match(LIST);
				if (m && /\d/.test(m[2]) === ordered) {
					const t = m[3].match(TASK);
					const cls = [m[1].length >= 2 ? 'sub' : '', t ? 'task' : ''].filter(Boolean).join(' ');
					const box = t
						? o.tasks
							? `<input type="checkbox" data-task="${task++}"${t[1] !== ' ' ? ' checked' : ''} aria-label="Hecho"> `
							: t[1] !== ' ' ? '☑ ' : '☐ '
						: '';
					const body = t ? m[3].slice(t[0].length) : m[3];
					items.push(`<li${cls ? ` class="${cls}"` : ''}>${box}${t && t[1] !== ' ' ? `<span class="done">${inline(body, o)}</span>` : inline(body, o)}</li>`);
					i++;
				} else if (lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && items.length) {
					// Continuación de la línea anterior
					items[items.length - 1] = items[items.length - 1].replace(/<\/li>$/, `<br>${inline(lines[i].trim(), o)}</li>`);
					i++;
				} else break;
			}
			i--;
			html.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`);
			continue;
		}

		// Cita
		if (/^\s*>\s?/.test(line)) {
			flush();
			const q: string[] = [];
			while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
			i--;
			html.push(`<blockquote>${q.map((l) => inline(l, o)).join('<br>')}</blockquote>`);
			continue;
		}

		if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
			flush();
			html.push('<hr>');
			continue;
		}

		if (!line.trim()) flush();
		else para.push(line);
	}
	flush();
	return html.join('');
}
