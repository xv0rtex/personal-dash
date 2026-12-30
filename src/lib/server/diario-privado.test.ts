// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// El diario no sale de su sitio: solo sus rutas (y los datos de la demo) pueden importarlo o leer
// sus tablas. Si esta prueba falla, algo nuevo lo está leyendo: TARS, la búsqueda, un aviso…
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(import.meta.dirname, '../..');
const ALLOWED = [/^lib\/server\/diario\.ts$/, /^lib\/server\/diario-privado\.test\.ts$/, /^lib\/server\/db\.ts$/, /^lib\/server\/demo\/seed\.ts$/, /^routes\/api\/diario\//, /^routes\/\(app\)\/objetivos\/diario\//];

test('solo las rutas del diario leen el diario', () => {
	const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.(ts|svelte)$/.test(f)).map((f) => relative(SRC, join(SRC, f)).replaceAll('\\', '/'));
	assert.ok(files.length > 100);
	const readers = files.filter((f) => /['"/]diario(\.ts)?['"]|\b(FROM|INTO|UPDATE|JOIN)\s+diary(_photos)?\b/.test(readFileSync(join(SRC, f), 'utf8').replace(/['"]\/objetivos\/diario['"]/g, '')));
	assert.deepEqual(readers.filter((f) => !ALLOWED.some((a) => a.test(f))), []);
});

test('todas las rutas del diario piden que esté abierto', () => {
	const dir = join(SRC, 'routes/api/diario');
	const routes = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('+server.ts'));
	assert.ok(routes.length >= 4);
	for (const f of routes) {
		if (f.replaceAll('\\', '/') === 'abrir/+server.ts') continue;
		const s = readFileSync(join(dir, f), 'utf8');
		const handlers = s.match(/export (async )?function (GET|POST|PUT|PATCH|DELETE)\b/g) ?? [];
		assert.equal(s.match(/requireOpen\(locals\)/g)?.length, handlers.length, f);
	}
});
