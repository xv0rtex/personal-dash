// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests del lector del cerebro: una nota privada no sale por ninguna vía.
// npm test  (node --test, sin dependencias)
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);

let root = '';
const put = (rel: string, text: string) => {
	const full = join(root, rel);
	mkdirSync(join(full, '..'), { recursive: true });
	writeFileSync(full, text);
};

// Todo lo que lleve «SECRETO» no debe salir nunca
const VAULT: Record<string, string> = {
	'AGENTS.md': '# Normas del cerebro\n\nNormas.\n',
	'wiki/hot.md': '---\ntipo: hot\ncreado: 2026-12-01\nactualizado: 2026-12-10\n---\n\n# Cómo piensa\n\nPiensa rápido.\n',
	'wiki/ahora.md': '---\ntipo: ahora\naliases: [en qué está ahora]\n---\n\n# Ahora\n\n- Ver [[privado]] y [[secreto-salud|lo de salud]] y [[wiki/privado]] y [[privado#Salud|]].\n- Sigue con [[migracion-crm|Campsol]].\n',
	'wiki/log.md': '---\ntipo: registro\n---\n\n# Registro\n\n## [2026-12-08] inbox | Repaso viejo\n- [[hot]]: algo viejo.\n\n## [2026-12-09] inbox | Repaso nocturno\n- [[privado]]: añadido SECRETO-LOG.\n- [[migracion-crm]]: decisión de usar MySQL.\n- [[ahora]]: idea nueva.\n\n## [2026-12-10] lint | Lint\n- [[migracion-crm|Campsol]]: enlace arreglado.\n- [[el TFG]]: propiedad.\n',
	'wiki/index.md': '---\ntipo: indice\n---\n\n- [[privado]]: datos sensibles, solo bajo pregunta directa.\n- [[migracion-crm]]\n',
	'wiki/privado.md': '---\ntipo: privado\nprivado: true\naliases: [Salud, datos sensibles]\n---\n\n# Privado\n\nSECRETO-1 una operación. Ver [[migracion-crm]].\n',
	'wiki/personas/secreto-salud.md': '---\ntipo: persona\nprivado: "true"\naliases: [Médico]\n---\n\nSECRETO-2\n',
	'wiki/temas/roto.md': '---\ntipo: tema\naliases: [Roto]\n\nSECRETO-3 sin cerrar el frontmatter\n',
	'wiki/temas/sin-fm.md': '# Sin frontmatter\n\nSECRETO-4\n',
	'wiki/temas/duplicado.md': '---\ntipo: tema\nprivado: false\nprivado: true\n---\n\nSECRETO-5\n',
	'wiki/temas/abajo.md': '---\ntipo: tema\nprivado:\n  true\n---\n\nSECRETO-6\n',
	'wiki/temas/mayus.md': '---\ntipo: tema\nPrivado: Sí\n---\n\nSECRETO-7\n',
	'wiki/temas/tab.md': '---\ntipo: tema\n\tprivado: false\n---\n\nSECRETO-8\n',
	'wiki/temas/corchete.md': '---\ntipo: tema\naliases: [sin cerrar\n---\n\nSECRETO-9\n',
	'wiki/temas/vacio.md': '---\ntipo: tema\nprivado:\n---\n\nSECRETO-10\n',
	'wiki/temas/publico.md': '---\ntipo: tema\nprivado: false\naliases: [Coche]\n---\n\nEl coche es un Laguna.\n',
	'wiki/privado.sync-conflict-20261210-120000-ABCDEFG.md': '---\ntipo: privado\nprivado: true\n---\n\nSECRETO-11\n',
	'wiki/proyectos/migracion-crm.md': '---\ntipo: proyecto\nestado: activo\narea: [freelance]\naliases: [Campsol, migración CRM]\n---\n\n# Migración del CRM\n\nUsa MySQL. Relacionado: [[ahora]].\n',
	'wiki/proyectos/tfg-riego-inteligente.md': '---\ntipo: proyecto\nestado: activo\narea: [uni, homelab]\nplazo: 2027-06-15\nactualizado: 2026-12-09\naliases: [TFG, trabajo de fin de grado]\n---\n\n# TFG: riego inteligente\n',
	'wiki/organizaciones/uni-norte.md': '---\ntipo: organizacion\narea: [uni]\naliases: [UniNorte, la uni, Universidad del Norte]\n---\n\n# UniNorte\n',
	'wiki/temas/migraciones-de-aves.md': '---\ntipo: tema\narea: personal\naliases: [Aves]\n---\n\n# Migraciones de aves\n',
	'wiki/herramientas/docker.md': '---\ntipo: herramienta\naliases: [Docker, contenedores]\n---\n\n# Docker\n',
	'wiki/herramientas/podman.md': '---\ntipo: herramienta\naliases: [Podman, contenedores]\n---\n\n# Podman\n',
	'output/2026-12-10-informe-privado.md': '---\nprivado: true\n---\n\nSECRETO-12 informe sensible\n',
	'output/2026-12-10-informe.md': '# Informe\n\nINFORME-PUBLICO sin frontmatter (en output/ se puede).\n',
	'raw/fuente-original.md': '# Fuente\n\nSECRETO-RAW una sección sensible.\n',
	'raw/import/memoria.md': 'SECRETO-IMPORT\n',
	[`raw/inbox/inbox-tars-${month}.md`]: `# Inbox\n\n- ${month}-01 10:00 · CAPTURA-MES decide algo.\n`,
	'raw/inbox/inbox-tars-2020-01.md': '# Inbox viejo\n\n- 2020-01-01 10:00 · SECRETO-VIEJO\n',
	'.obsidian/app.json': '{"SECRETO-OBSIDIAN": true}',
	'.git/config': 'SECRETO-GIT'
};

const PRIVATE_REFS = [
	// por ruta
	'wiki/privado.md',
	'wiki/privado',
	'/wiki/privado.md',
	'wiki//privado.md',
	'wiki/./privado.md',
	'./wiki/privado.md',
	'wiki\\privado.md',
	// por nombre, enlace y alias (sin distinguir mayúsculas ni tildes)
	'privado',
	'Privado',
	'PRIVADO.md',
	'privado.md',
	'[[privado]]',
	'[[privado|texto]]',
	'[[privado#Salud]]',
	'![[privado]]',
	'Salud',
	'salud',
	'SALUD',
	'datos sensibles',
	'Datos Sensibles',
	// el resto de privadas
	'secreto-salud',
	'Médico',
	'medico',
	'wiki/personas/secreto-salud.md',
	'roto',
	'Roto',
	'wiki/temas/roto.md',
	'sin-fm',
	'wiki/temas/sin-fm.md',
	'duplicado',
	'abajo',
	'mayus',
	'tab',
	'corchete',
	'vacio',
	'wiki/privado.sync-conflict-20261210-120000-ABCDEFG.md',
	'output/2026-12-10-informe-privado.md',
	'2026-12-10-informe-privado',
	// raw/ (salvo el inbox del mes) y lo oculto
	'raw/fuente-original.md',
	'fuente-original',
	'raw/import/memoria.md',
	'raw/inbox/inbox-tars-2020-01.md',
	'inbox-tars-2020-01',
	'.obsidian/app.json',
	'.git/config',
	'wiki/enlace.md',
	'enlace',
	'wiki/carpeta-enlace/fuente-original.md',
	// salir del vault
	'../etc/passwd',
	'wiki/../raw/fuente-original.md',
	'wiki/../../etc/passwd'
];

type Lector = typeof import('./cerebro-lector.ts');
let L: Lector;

/** Todo lo que devuelve el lector por cualquier vía, en un solo texto */
function everything(): string {
	const out: unknown[] = [];
	const safe = (fn: () => unknown) => {
		try {
			out.push(fn());
		} catch (e) {
			out.push(String(e instanceof Error ? e.message : e));
		}
	};
	for (const q of ['secreto', 'SECRETO-1', 'salud', 'operación', 'sensible', 'privado', 'raw', 'informe', 'migracion', 'true']) safe(() => L.search(q, 200));
	for (const r of PRIVATE_REFS) {
		safe(() => L.readNote(r, 400_000));
		safe(() => L.readForAssistant(r, 400_000));
		safe(() => L.resolveNote(r));
		safe(() => L.backlinks(r));
		safe(() => L.maybeNote(r, 400_000));
	}
	for (const d of ['wiki', 'wiki/', 'wiki/temas', 'wiki/personas', 'output', 'raw/inbox', 'raw', 'raw/import', '.obsidian', 'wiki/carpeta-enlace'])
		safe(() => L.listDir(d)), safe(() => L.readForAssistant(d.endsWith('/') ? d : `${d}/`));
	safe(() => L.tree('wiki'));
	safe(() => L.tree('output'));
	safe(() => L.publicNotes({ inbox: true }));
	safe(() => L.inboxLines(500));
	safe(() => L.inboxText('tars', 400_000));
	safe(() => L.recentLog(50));
	safe(() => L.cambiosDesde('2000-01-01'));
	safe(() => L.lineaCambios('2026-12-10'));
	safe(() => L.pendingReview(50));
	safe(() => L.conflicts());
	safe(() => L.indexNotes());
	for (const r of PRIVATE_REFS) safe(() => L.findByAlias(r)), safe(() => L.mentionedNotes(`qué sabes de ${r}`));
	safe(() => L.mentionedNotes('¿Qué pasa con Salud, el Médico, lo Roto, Datos Sensibles y privado?'));
	for (const n of ['ahora', 'index', 'hot', 'migracion-crm', 'Campsol', 'publico']) {
		safe(() => L.readNote(n, 400_000));
		safe(() => L.backlinks(n));
	}
	return JSON.stringify(out);
}

before(async () => {
	root = mkdtempSync(join(tmpdir(), 'cerebro-'));
	for (const [rel, text] of Object.entries(VAULT)) put(rel, text);
	// Enlaces simbólicos: a una fuente de raw/ y a una carpeta de raw/
	symlinkSync(join(root, 'raw/fuente-original.md'), join(root, 'wiki/enlace.md'));
	symlinkSync(join(root, 'raw'), join(root, 'wiki/carpeta-enlace'));
	process.env.CEREBRO_PATH = root;
	L = await import('./cerebro-lector.ts');
	L._resetLector();
});

after(() => rmSync(root, { recursive: true, force: true }));

describe('privado: no sale por ninguna vía', () => {
	test('ningún «SECRETO» en nada de lo que devuelve el lector', () => {
		const all = everything();
		const leaks = all.match(/SECRETO[-\w]*/g);
		assert.equal(leaks, null, `Se ha filtrado: ${[...new Set(leaks ?? [])].join(', ')}`);
	});

	test('ni la ruta ni el nombre de las notas privadas aparecen en listados, árbol, búsquedas ni backlinks', () => {
		const all = everything();
		for (const name of ['privado.md', 'secreto-salud', 'roto.md', 'sin-fm', 'duplicado', 'abajo.md', 'mayus', 'tab.md', 'corchete', 'vacio', 'informe-privado', 'fuente-original', 'sync-conflict', 'enlace.md', 'inbox-tars-2020-01'])
			assert.ok(!all.includes(name), `Aparece «${name}»`);
	});

	test('leer por ruta, nombre, alias o enlace falla igual que si no existiera', () => {
		const missing = (() => {
			try {
				L.readNote('no-existe-esta-nota');
				return '';
			} catch (e) {
				return (e as Error).message;
			}
		})();
		for (const r of PRIVATE_REFS) {
			assert.throws(() => L.readNote(r), `readNote(${JSON.stringify(r)}) no ha fallado`);
			assert.equal(L.resolveNote(r), null, `resolveNote(${JSON.stringify(r)})`);
			if (!r.includes('..') && !r.startsWith('.obsidian') && !r.startsWith('.git') && !r.includes('enlace') && !r.includes('\\'))
				assert.throws(() => L.readNote(r), (e: Error) => e.message === missing, `«${r}» no responde como una nota que no existe`);
		}
	});

	test('las líneas que enlazan a notas privadas no salen (ni el enlace ni lo que dicen)', () => {
		const ahora = L.readNote('ahora').text;
		assert.ok(!/privado|secreto-salud|lo de salud/.test(ahora), ahora);
		assert.ok(ahora.includes('[[migracion-crm|Campsol]]'), 'las demás líneas y enlaces siguen');
		const index = L.readNote('wiki/index.md').text;
		assert.ok(!index.includes('privado') && index.includes('[[migracion-crm]]'), index);
		assert.ok(!L.readNote('wiki/log.md').text.includes('SECRETO'));
	});

	test('backlinks: la nota privada no cuenta como origen ni tiene backlinks', () => {
		const bl = L.backlinks('migracion-crm').map((b) => b.path);
		assert.ok(bl.includes('wiki/ahora.md'));
		assert.ok(!bl.some((p) => p.includes('privado')), JSON.stringify(bl));
		assert.deepEqual(L.backlinks('privado'), []);
		assert.deepEqual(L.backlinks('wiki/privado.md'), []);
	});

	test('listados y árbol', () => {
		const wiki = L.listDir('wiki');
		assert.ok(wiki.files.includes('ahora.md') && !wiki.files.includes('privado.md'));
		assert.ok(!wiki.files.some((f) => f.includes('sync-conflict') || f === 'enlace.md'));
		assert.ok(!wiki.dirs.includes('carpeta-enlace'));
		assert.deepEqual(L.listDir('wiki/temas').files, ['migraciones-de-aves.md', 'publico.md']);
		assert.deepEqual(L.listDir('wiki/personas').files, []);
		const out = L.tree('output').map((n) => n.path);
		assert.deepEqual(out, ['output/2026-12-10-informe.md']);
		assert.throws(() => L.listDir('raw'));
		assert.throws(() => L.listDir('raw/import'));
		assert.deepEqual(L.listDir('raw/inbox').files, [`inbox-tars-${month}.md`]);
	});

	test('si una nota pasa a privada, deja de salir al momento (sin esperar a ninguna caché)', () => {
		assert.ok(L.readNote('publico').text.includes('Laguna'));
		assert.equal(L.search('Laguna').length, 1);
		put('wiki/temas/publico.md', '---\ntipo: tema\nprivado: true\naliases: [Coche]\n---\n\nEl coche es un Laguna. SECRETO-13\n');
		assert.throws(() => L.readNote('publico'));
		assert.throws(() => L.readNote('Coche'));
		assert.equal(L.search('Laguna').length, 0);
		assert.ok(!everything().includes('SECRETO-13'));
		put('wiki/temas/publico.md', VAULT['wiki/temas/publico.md']);
		assert.ok(L.readNote('Coche').text.includes('Laguna'));
	});

	test('los conflictos de Syncthing de notas privadas no se nombran, solo se cuentan', () => {
		const c = L.conflicts();
		assert.deepEqual(c.files, []);
		assert.equal(c.hidden, 1);
	});
});

describe('lo que sí se lee', () => {
	test('wiki/, output/ y el inbox del mes', () => {
		assert.ok(L.readNote('hot').text.includes('Piensa rápido'));
		assert.ok(L.readNote('Campsol').path === 'wiki/proyectos/migracion-crm.md');
		assert.ok(L.readNote('migración crm').path === 'wiki/proyectos/migracion-crm.md');
		assert.ok(L.readNote('output/2026-12-10-informe.md').text.includes('INFORME-PUBLICO'));
		assert.ok(L.readNote(`raw/inbox/inbox-tars-${month}.md`).text.includes('CAPTURA-MES'));
		assert.equal(L.inboxLines()[0]?.text, 'CAPTURA-MES decide algo.');
		assert.ok(L.search('CAPTURA-MES').length === 1);
		assert.ok(L.readNote('AGENTS.md').text.includes('Normas'));
		assert.ok(L.readForAssistant('wiki/').includes('ahora.md'));
	});
});

describe('índice de frontmatter y alias', () => {
	test('guarda las propiedades de wiki/ y deja fuera lo privado', () => {
		const tfg = L.indexNote('wiki/proyectos/tfg-riego-inteligente.md');
		assert.deepEqual(tfg && { tipo: tfg.tipo, estado: tfg.estado, area: tfg.area, plazo: tfg.plazo, actualizado: tfg.actualizado, titulo: tfg.titulo }, {
			tipo: 'proyecto',
			estado: 'activo',
			area: ['uni', 'homelab'],
			plazo: '2027-06-15',
			actualizado: '2026-12-09',
			titulo: 'TFG: riego inteligente'
		});
		assert.deepEqual(L.indexNote('wiki/temas/migraciones-de-aves.md')?.area, ['personal'], 'area suelta se lee como lista');
		const paths = L.indexNotes().map((n) => n.path);
		assert.ok(paths.every((p) => p.startsWith('wiki/')));
		for (const bad of ['wiki/privado.md', 'wiki/personas/secreto-salud.md', 'wiki/temas/roto.md', 'wiki/temas/sin-fm.md', 'wiki/temas/vacio.md']) assert.ok(!paths.includes(bad), bad);
	});

	test('alias sin mayúsculas, tildes ni artículos', () => {
		const p = (t: string) => {
			const r = L.findByAlias(t);
			return r && 'path' in r ? r.path : r;
		};
		assert.equal(p('el TFG'), 'wiki/proyectos/tfg-riego-inteligente.md');
		assert.equal(p('la uni'), 'wiki/organizaciones/uni-norte.md');
		assert.equal(p('UNIVERSIDAD del norte'), 'wiki/organizaciones/uni-norte.md');
		assert.equal(p('Migración CRM'), 'wiki/proyectos/migracion-crm.md');
		assert.equal(p('migracion-crm'), 'wiki/proyectos/migracion-crm.md');
		assert.equal(p('Salud'), null, 'alias de una nota privada');
		assert.equal(p('Médico'), null);
	});

	test('por prefijo solo si es único; si hay más de una, no adivina', () => {
		assert.deepEqual(L.findByAlias('Camps'), { path: 'wiki/proyectos/migracion-crm.md', how: 'prefijo' });
		const migra = L.findByAlias('migra');
		assert.ok(migra && 'ambiguous' in migra && migra.ambiguous.length === 2, JSON.stringify(migra));
		const cont = L.findByAlias('contenedores');
		assert.ok(cont && 'ambiguous' in cont, 'alias exacto repetido en dos notas');
		assert.equal(L.findByAlias('cam'), null, 'menos de 4 letras, nada');
	});

	test('cerebro_leer entiende alias con artículos y prefijos únicos', () => {
		assert.equal(L.readNote('el TFG').path, 'wiki/proyectos/tfg-riego-inteligente.md');
		assert.equal(L.readNote('Camps').path, 'wiki/proyectos/migracion-crm.md');
		assert.throws(() => L.readNote('migra'), 'ambiguo');
		assert.throws(() => L.readNote('el Médico'));
	});

	test('notas nombradas en una pregunta', () => {
		const m = (t: string, tipos?: string[]) => L.mentionedNotes(t, { tipos }).map((n) => n.path).sort();
		assert.deepEqual(m('¿Cómo va lo de Camps y el TFG?'), ['wiki/proyectos/migracion-crm.md', 'wiki/proyectos/tfg-riego-inteligente.md']);
		assert.deepEqual(m('¿qué tengo pendiente en la Universidad del Norte?'), ['wiki/organizaciones/uni-norte.md']);
		assert.deepEqual(m('cómo va la migra'), [], 'ambiguo: no carga ninguna');
		assert.deepEqual(m('háblame de contenedores'), [], 'alias repetido: no carga ninguna');
		assert.deepEqual(m('¿qué tal el TFG y la uni?', ['proyecto']), ['wiki/proyectos/tfg-riego-inteligente.md'], 'filtro por tipo');
		assert.deepEqual(m('¿cómo estoy de salud? lo de privado y el médico'), []);
		assert.deepEqual(m('hola, ¿qué tal todo?'), []);
	});

	test('se recarga solo cuando cambian archivos', async () => {
		L._resetLector({ debounceMs: 40, sweepMs: 60_000 });
		assert.equal(L.findByAlias('Novedad'), null);
		put('wiki/temas/nueva.md', '---\ntipo: tema\naliases: [Novedad]\n---\n\n# Nueva\n');
		await new Promise((r) => setTimeout(r, 400));
		assert.deepEqual(L.findByAlias('Novedad'), { path: 'wiki/temas/nueva.md', how: 'exacto' });
		// Y si pasa a privada, sale del índice
		put('wiki/temas/nueva.md', '---\ntipo: tema\nprivado: true\naliases: [Novedad]\n---\n\nSECRETO-14\n');
		await new Promise((r) => setTimeout(r, 400));
		assert.equal(L.findByAlias('Novedad'), null);
		assert.ok(!L.indexNotes().some((n) => n.path === 'wiki/temas/nueva.md'));
		rmSync(join(root, 'wiki/temas/nueva.md'));
	});

	test('aunque no llegue el aviso, el repaso periódico lo recoge', async () => {
		L._resetLector({ debounceMs: 60_000, sweepMs: 80 });
		assert.equal(L.findByAlias('Repaso'), null);
		put('wiki/temas/repaso.md', '---\ntipo: tema\naliases: [Repaso]\n---\n\n# Repaso\n');
		await new Promise((r) => setTimeout(r, 250));
		assert.deepEqual(L.findByAlias('Repaso'), { path: 'wiki/temas/repaso.md', how: 'exacto' });
		rmSync(join(root, 'wiki/temas/repaso.md'));
		L._resetLector();
	});
});

describe('consultas por propiedades', () => {
	test('proyectos activos, por área y plazos con «quedan N días»', () => {
		assert.deepEqual(
			L.proyectosActivos().map((n) => n.path),
			['wiki/proyectos/tfg-riego-inteligente.md', 'wiki/proyectos/migracion-crm.md'],
			'primero el que tiene plazo'
		);
		assert.deepEqual(
			L.porArea('Uni').map((n) => n.path),
			['wiki/organizaciones/uni-norte.md', 'wiki/proyectos/tfg-riego-inteligente.md']
		);
		assert.deepEqual(L.porArea('uni', { tipo: 'proyecto' }).map((n) => n.path), ['wiki/proyectos/tfg-riego-inteligente.md']);
		assert.deepEqual(L.porArea('freelance').map((n) => n.path), ['wiki/proyectos/migracion-crm.md']);
		const p = L.plazosProximos(200, { hoy: '2027-06-01' });
		assert.equal(p.length, 1);
		assert.equal(p[0].dias, 14);
		assert.equal(p[0].quedan, 'quedan 14 días');
		assert.equal(L.plazosProximos(10, { hoy: '2027-06-01' }).length, 0, 'fuera de la ventana');
		assert.equal(L.plazosProximos(10, { hoy: '2027-06-17' }).length, 0, 'pasado y sin `pasados`');
		assert.equal(L.plazosProximos(10, { hoy: '2027-06-17', pasados: 7 })[0]?.quedan, 'se pasó hace 2 días');
		assert.equal(L.quedan(0), 'es hoy');
		assert.equal(L.quedan(1), 'vence mañana');
		assert.equal(L.daysBetween('2027-03-27', '2027-03-29'), 2, 'sin líos con el cambio de hora');
	});
	test('lo privado no sale en las consultas aunque tenga plazo o estado', () => {
		put('wiki/proyectos/secreto.md', '---\ntipo: proyecto\nestado: activo\narea: [uni]\nplazo: 2027-06-10\nprivado: true\n---\n\nSECRETO-15\n');
		L._resetLector();
		assert.ok(!JSON.stringify([L.proyectosActivos(), L.porArea('uni'), L.plazosProximos(400, { hoy: '2027-06-01' })]).includes('secreto'));
		rmSync(join(root, 'wiki/proyectos/secreto.md'));
		L._resetLector();
	});
});

describe('qué ha cambiado (wiki/log.md)', () => {
	test('entradas desde ayer y notas tocadas, sin las privadas', () => {
		const c = L.cambiosDesde('2026-12-09');
		assert.deepEqual(c.entradas.map((e) => e.titulo), ['Repaso nocturno', 'Lint']);
		assert.deepEqual(c.notas, ['Migración del CRM', 'Ahora', 'TFG: riego inteligente']);
		assert.equal(L.lineaCambios('2026-12-10'), 'En tu cerebro desde ayer: se han actualizado 3 notas: Migración del CRM, Ahora y TFG: riego inteligente.');
		assert.equal(L.lineaCambios('2026-12-11'), 'En tu cerebro desde ayer: se han actualizado 2 notas: Migración del CRM y TFG: riego inteligente.');
		assert.equal(L.lineaCambios('2026-12-20'), null);
		assert.ok(!JSON.stringify(L.cambiosDesde('2000-01-01')).toLowerCase().includes('privado'));
	});
});

describe('frontmatter', () => {
	const cases: [string, string, boolean][] = [
		['wiki/a.md', '---\ntipo: tema\n---\nx', false],
		['wiki/a.md', '---\nprivado: true\n---\nx', true],
		['wiki/a.md', '---\nprivado: TRUE\n---\nx', true],
		['wiki/a.md', "---\nprivado: 'yes'\n---\nx", true],
		['wiki/a.md', '---\nprivado: false\n---\nx', false],
		['wiki/a.md', '---\nprivado: no\n---\nx', false],
		['wiki/a.md', '---\nprivate: true\n---\nx', true],
		['wiki/a.md', '---\nprivado: [true]\n---\nx', true],
		['wiki/a.md', '\uFEFF---\nprivado: true\n---\nx', true],
		['wiki/a.md', '---\r\nprivado: true\r\n---\r\nx', true],
		['wiki/a.md', '---\ntipo: tema\n', true],
		['wiki/a.md', 'sin frontmatter', true],
		['output/a.md', 'sin frontmatter', false],
		['output/a.md', '---\nroto: [\n---\n', true],
		['raw/inbox/inbox-tars-2026-12.md', '# Inbox\n- línea', false],
		['wiki/a.md', '---\ntipo: tema\n: nada\n---\nx', true],
		['wiki/a.md', '---\naliases:\n  - Uno\n  - Dos\n---\nx', false],
		['wiki/a.md', '---\ndescripcion: |\n  texto largo\n  más texto\n---\nx', false]
	];
	for (const [rel, text, priv] of cases)
		test(`${JSON.stringify(text.slice(0, 40))} en ${rel.split('/')[0]} → ${priv ? 'privada' : 'pública'}`, () => assert.equal(L.isPrivateText(text, rel), priv));
});

describe('nadie más lee el vault', () => {
	// Todo acceso al vault pasa por cerebro-lector.ts. cerebro.ts solo escribe en el inbox (y el git y el
	// bibliotecario van por el taller). Si alguien usa la raíz del vault o vaultPath en otro sitio, falla.
	const src = join(import.meta.dirname, '..', '..');
	const files: string[] = [];
	const walk = (d: string) => {
		for (const f of readdirSync(d)) {
			const full = join(d, f);
			if (statSync(full).isDirectory()) walk(full);
			else if (/\.(ts|svelte|js)$/.test(f) && !f.endsWith('.test.ts')) files.push(full);
		}
	};
	walk(src);
	const ALLOWED: Record<string, RegExp> = {
		'lib/server/cerebro-lector.ts': /./,
		'lib/server/config.ts': /cerebroPath|CEREBRO_PATH/,
		'lib/features.ts': /CEREBRO_PATH/,
		'lib/server/cerebro.ts': /vaultPath|cerebroRoot|cerebroPath/
	};
	test('solo cerebro-lector.ts (y la escritura del inbox) tocan rutas del vault', () => {
		const bad: string[] = [];
		for (const f of files) {
			const rel = relative(src, f).split('\\').join('/');
			if (ALLOWED[rel]) continue;
			const text = readFileSync(f, 'utf8');
			if (/\bvaultPath\b|\bcerebroRoot\b|config\.cerebroPath|\bCEREBRO_PATH\b/.test(text))
				bad.push(rel);
		}
		assert.deepEqual(bad, []);
	});
	test('cerebro.ts no lee notas (solo escribe en el inbox)', () => {
		const text = readFileSync(join(src, 'lib/server/cerebro.ts'), 'utf8');
		assert.ok(!/readdirSync|realpathSync/.test(text), 'cerebro.ts no debe recorrer el vault');
		assert.equal(text.match(/readFileSync\(/g)?.length ?? 0, 1, 'solo lee su propio archivo de inbox antes de añadir');
		assert.ok(!/writeFileSync\([^)]*wiki|vaultPath\(['"`]wiki/.test(text), 'nunca escribe en wiki/');
	});
});
