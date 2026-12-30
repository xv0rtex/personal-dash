// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Saca del código los textos de la interfaz (en español) para traducirlos.
//   node scripts/i18n-extract.mjs            → lista lo que falta en src/lib/i18n/en.ts
//   node scripts/i18n-extract.mjs --all      → todo lo encontrado
// Un texto con trozos variables sale como patrón: «Hace {0} días».
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'svelte/compiler';
import ts from 'typescript';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'src');
const walkDir = (d, out = []) => {
	for (const n of readdirSync(d)) {
		const p = join(d, n);
		if (statSync(p).isDirectory()) walkDir(p, out);
		else out.push(p);
	}
	return out;
};

/** texto → dónde sale (para revisar) */
const found = new Map();
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const LETTER = /\p{L}/u;
const SPANISHY = /[áéíóúñü¿¡«»…]|\s/i;

function looksLikeUi(s, strict) {
	if (!LETTER.test(s) || s.length > 400 || s.length < 2) return false;
	if (/^M[\d\s.,a-zA-Z-]+$/.test(s) && /\d/.test(s)) return false; // trazos de iconos
	if (/^(https?:|\/|#|\.{1,2}\/|[\w.-]+@)/.test(s) && !/\s/.test(s)) return false;
	if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|PRAGMA|DROP)\b/.test(s)) return false;
	if (/^[\w$./:@-]+$/.test(s) && !/^[A-ZÁÉÍÓÚÑ¿¡][a-záéíóúñü]+$/.test(s)) return false; // identificadores, rutas, clases
	if (/[{}<>]|=>|\\n\\n/.test(s.replace(/\{\d+\}/g, ''))) return false;
	if (strict && !SPANISHY.test(s) && !/^[A-ZÁÉÍÓÚÑ¿¡]/.test(s)) return false;
	// Solo patrón sin letras fijas suficientes: no sirve
	if (/\{\d+\}/.test(s) && (s.replace(/\{\d+\}/g, '').match(/\p{L}/gu) ?? []).length < 3) return false;
	return true;
}
function add(raw, file, strict = true) {
	const s = norm(raw);
	if (!looksLikeUi(s, strict)) return;
	if (!found.has(s)) found.set(s, relative(ROOT, file));
}

// ---- Expresiones (ESTree, de Svelte) ------------------------------------------------------
const SKIP_CALLS = new Set(['api', 'fetch', 'goto', 'import', 'require', 'querySelector', 'querySelectorAll', 'getItem', 'setItem', 'removeItem', 'matchMedia', 'addEventListener', 'removeEventListener', 'prepare', 'exec', 'test', 'match', 'replace', 'split', 'join', 'startsWith', 'endsWith', 'includes', 'indexOf', 'getSetting', 'setSetting', 'keep', 'recall', 'toLocaleDateString', 'toLocaleString', 'toLocaleTimeString', 'padStart', 'padEnd', 'createElement', 'get', 'has', 'set', 'delete']);
function calleeName(n) {
	const c = n.callee;
	return c?.type === 'Identifier' ? c.name : c?.type === 'MemberExpression' && c.property?.type === 'Identifier' ? c.property.name : '';
}
function walkExpr(n, file, parentKey = '') {
	if (!n || typeof n !== 'object') return;
	if (Array.isArray(n)) return n.forEach((x) => walkExpr(x, file, parentKey));
	switch (n.type) {
		case 'Literal':
			if (typeof n.value === 'string') add(n.value, file);
			return;
		case 'TemplateLiteral': {
			if (!n.expressions.length) add(n.quasis[0].value.cooked ?? '', file);
			else add(n.quasis.map((q, i) => (q.value.cooked ?? '') + (i < n.expressions.length ? `{${i}}` : '')).join(''), file);
			n.expressions.forEach((e) => walkExpr(e, file));
			return;
		}
		case 'CallExpression':
		case 'NewExpression': {
			if (n.callee?.type === 'MemberExpression' && n.callee.object?.type === 'Identifier' && n.callee.object.name === 'console') return;
			const name = calleeName(n);
			walkExpr(n.callee, file);
			if (SKIP_CALLS.has(name)) return n.arguments.forEach((a) => a.type !== 'Literal' && a.type !== 'TemplateLiteral' && walkExpr(a, file));
			return n.arguments.forEach((a) => walkExpr(a, file));
		}
		case 'ImportDeclaration':
		case 'ImportExpression':
		case 'ExportAllDeclaration':
		case 'TSTypeAnnotation':
		case 'TSTypeAliasDeclaration':
		case 'TSInterfaceDeclaration':
		case 'TSLiteralType':
		case 'TSUnionType':
		case 'TSTypeReference':
		case 'TSAsExpression' === n.type && null:
			return;
		case 'TSAsExpression':
		case 'TSSatisfiesExpression':
		case 'TSNonNullExpression':
			return walkExpr(n.expression, file);
		case 'BinaryExpression':
			// Comparaciones con un valor interno (status === 'done'): no son texto
			if (['===', '!==', '==', '!='].includes(n.operator)) {
				if (n.left.type !== 'Literal') walkExpr(n.left, file);
				if (n.right.type !== 'Literal') walkExpr(n.right, file);
				return;
			}
			break;
		case 'Property':
			if (n.computed) walkExpr(n.key, file);
			return walkExpr(n.value, file);
		case 'MemberExpression':
			walkExpr(n.object, file);
			if (n.computed && n.property.type !== 'Literal') walkExpr(n.property, file);
			return;
		case 'SwitchCase':
			return walkExpr(n.consequent, file);
	}
	for (const k in n) {
		if (k === 'type' || k === 'loc' || k === 'start' || k === 'end' || k === 'typeAnnotation' || k === 'returnType' || k === 'typeParameters' || k === 'typeArguments') continue;
		const v = n[k];
		if (v && typeof v === 'object') walkExpr(v, file, k);
	}
}

// ---- Plantillas Svelte ---------------------------------------------------------------------
const ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label']);
const SKIP_EL = new Set(['script', 'style', 'code', 'pre', 'svg', 'kbd']);
function seq(nodes, file) {
	// Texto y {expresiones} seguidos son un solo nodo de texto en el DOM
	let buf = '';
	let holes = 0;
	let any = false;
	const flush = () => {
		if (any) add(buf, file, false);
		buf = '';
		holes = 0;
		any = false;
	};
	for (const n of nodes) {
		if (n.type === 'Text') {
			buf += n.data;
			if (LETTER.test(n.data)) any = true;
		} else if (n.type === 'ExpressionTag') {
			buf += `{${holes++}}`;
			walkExpr(n.expression, file);
		} else flush();
	}
	flush();
}
function walkTpl(n, file) {
	if (!n || typeof n !== 'object') return;
	if (Array.isArray(n)) return n.forEach((x) => walkTpl(x, file));
	if (n.type === 'Fragment') {
		seq(n.nodes, file);
		return n.nodes.forEach((x) => walkTpl(x, file));
	}
	if (n.type === 'Text' || n.type === 'Comment') return;
	if (n.type === 'ExpressionTag' || n.type === 'HtmlTag' || n.type === 'ConstTag' || n.type === 'RenderTag') return walkExpr(n.expression ?? n.declaration, file);
	if (n.name && SKIP_EL.has(n.name)) return;
	if (n.attributes?.some((a) => a.type === 'Attribute' && a.name === 'translate' && Array.isArray(a.value) && a.value[0]?.data === 'no')) return;
	for (const a of n.attributes ?? []) {
		if (a.type === 'Attribute') {
			if (a.value === true) continue;
			const parts = Array.isArray(a.value) ? a.value : [a.value];
			if (ATTRS.has(a.name)) seq(parts, file);
			else parts.forEach((p) => p.type === 'ExpressionTag' && walkExpr(p.expression, file));
		} else if (a.expression) walkExpr(a.expression, file);
	}
	for (const k of ['fragment', 'consequent', 'alternate', 'body', 'fallback', 'pending', 'then', 'catch']) if (n[k]) walkTpl(n[k], file);
	for (const k of ['expression', 'test', 'key', 'value', 'error', 'context']) if (n[k] && n.type !== 'Attribute' && n[k].type && !['Fragment'].includes(n[k].type)) walkExpr(n[k], file);
}

// ---- TypeScript ----------------------------------------------------------------------------
const UI_PROPS = new Set(['summary', 'detail', 'label', 'title', 'message', 'fix', 'needs', 'desc', 'error', 'sub', 'hint', 'note', 'reply']);
const ERR_CALLS = new Set(['error', 'Error', 'fail', 'ApiError', 'bad', 'warn', 'ok', 'off', 'toast']);
function walkTs(file, opts = {}) {
	const src = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
	// Solo lo que acaba en pantalla: mensajes de error y campos como summary, detail, label…
	const inUi = (n) => {
		for (let p = n.parent; p; p = p.parent) {
			if ((ts.isCallExpression(p) || ts.isNewExpression(p)) && ERR_CALLS.has(ts.isIdentifier(p.expression) ? p.expression.text : ts.isPropertyAccessExpression(p.expression) ? p.expression.name.text : '')) return true;
			if (ts.isPropertyAssignment(p) && UI_PROPS.has(p.name.getText(src).replace(/['"]/g, ''))) return true;
			if (ts.isThrowStatement(p)) return true;
			if (ts.isFunctionLike(p) || ts.isBlock(p)) return false;
		}
		return false;
	};
	const add0 = add;
	const addIf = (text, node) => (!opts.onlyUi || inUi(node)) && add0(text, file);
	const visit = (n) => {
		if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isTypeNode(n) || ts.isTypeAliasDeclaration(n) || ts.isInterfaceDeclaration(n)) return;
		if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.expression.getText(src) === 'console') return;
		if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
			const e = n.expression;
			const name = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : '';
			if (SKIP_CALLS.has(name) || name === 'run' || name === 'all') {
				visit(e);
				n.arguments?.forEach((a) => !ts.isStringLiteralLike(a) && !ts.isTemplateExpression(a) && visit(a));
				return;
			}
		}
		if (ts.isBinaryExpression(n) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken].includes(n.operatorToken.kind)) {
			if (!ts.isStringLiteralLike(n.left)) visit(n.left);
			if (!ts.isStringLiteralLike(n.right)) visit(n.right);
			return;
		}
		if (ts.isPropertyAssignment(n)) {
			if (opts.skipProps?.has(n.name.getText(src).replace(/['"]/g, ''))) return;
			return visit(n.initializer);
		}
		if (ts.isCaseClause(n)) return n.statements.forEach(visit);
		if (ts.isElementAccessExpression(n)) return visit(n.expression);
		if (ts.isStringLiteralLike(n)) return addIf(n.text, n);
		if (ts.isTemplateExpression(n)) {
			addIf(n.head.text + n.templateSpans.map((s, i) => `{${i}}` + s.literal.text).join(''), n);
			return n.templateSpans.forEach((s) => visit(s.expression));
		}
		ts.forEachChild(n, visit);
	};
	visit(src);
}

// Qué se mira: todas las pantallas y componentes, las librerías compartidas y los ficheros del
// servidor cuyo texto llega a la pantalla (errores de la API, etiquetas, diagnóstico…). Los que
// son instrucciones para Claude o mensajes de Telegram o del teléfono no se traducen.
// Del servidor, enteros: los que son etiquetas y textos de pantalla
const SERVER_FULL = ['features.ts', 'diagnostics.ts', 'search.ts', 'cli-stream.ts', 'mail-labels.ts'];
const files = walkDir(SRC);
for (const f of files) {
	if (f.includes('/i18n/') || f.includes('/demo/') || f.endsWith('.test.ts')) continue;
	if (f.endsWith('.svelte')) {
		const ast = parse(readFileSync(f, 'utf8'), { modern: true, filename: f });
		walkTpl(ast.fragment, f);
		for (const s of [ast.instance, ast.module]) if (s) walkExpr(s.content, f);
	} else if (f.endsWith('.ts') && !f.endsWith('.d.ts')) {
		const rel = relative(SRC, f);
		const server = rel.startsWith('lib/server/');
		if (rel === 'lib/server/assistant.ts') continue;
		if (rel.startsWith('lib/') && !server) walkTs(f);
		// words y en: palabras para encontrar una página, no se enseñan
		else if (server && SERVER_FULL.includes(rel.slice(11))) walkTs(f, { skipProps: new Set(['words', 'en']) });
		// El resto del servidor y las rutas: solo errores y campos que se enseñan
		else walkTs(f, { onlyUi: true });
	}
}
// assistant.ts: solo las etiquetas de los pasos y de las tarjetas (lo demás son instrucciones)
{
	const f = join(SRC, 'lib/server/assistant.ts');
	const txt = readFileSync(f, 'utf8');
	const cut = (a, b) => txt.slice(txt.indexOf(a), txt.indexOf(b, txt.indexOf(a)));
	for (const part of [cut('const LOOKUP_STEP', '};'), cut('export function preview', '\n}\n')]) {
		const tmp = ts.createSourceFile('x.ts', part, ts.ScriptTarget.Latest, true);
		const v = (n) => {
			if (ts.isStringLiteralLike(n) && !ts.isPropertyAssignment(n.parent) ? true : ts.isStringLiteralLike(n) && n.parent.initializer === n) add(n.text, f);
			else if (ts.isTemplateExpression(n)) {
				add(n.head.text + n.templateSpans.map((s, i) => `{${i}}` + s.literal.text).join(''), f);
				n.templateSpans.forEach((s) => v(s.expression));
			} else ts.forEachChild(n, v);
		};
		v(tmp);
	}
}

let known = new Set();
const dict = join(SRC, 'lib/i18n/en.ts');
if (existsSync(dict)) for (const m of readFileSync(dict, 'utf8').matchAll(/^\t(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"):/gm)) known.add((m[1] ?? m[2]).replace(/\\(.)/g, '$1'));
const all = [...found.keys()].sort((a, b) => a.localeCompare(b, 'es'));
const list = process.argv.includes('--all') ? all : all.filter((s) => !known.has(s));
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
if (process.argv.includes("--where")) for (const s of list) console.log(found.get(s) + "\t" + JSON.stringify(s));
else if (out) writeFileSync(out, JSON.stringify(list, null, 1));
else for (const s of list) console.log(JSON.stringify(s));
console.error(`${all.length} textos · ${list.length} ${process.argv.includes('--all') ? 'en total' : 'sin traducir'}`);
