// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachNote, nameFor, seenAs } from './attach-rules.ts';

test('qué puede ver', () => {
	assert.equal(seenAs('foto.JPG', null), 'imagen');
	assert.equal(seenAs('foto', 'image/jpeg'), 'imagen');
	assert.equal(seenAs('Contrato.pdf', 'application/pdf'), 'pdf');
	assert.equal(seenAs('notas.md', null), 'texto');
	assert.equal(seenAs('IMG_1.HEIC', 'image/heic'), null);
	assert.equal(seenAs('video.mp4', 'video/mp4'), null);
	assert.equal(seenAs('datos.xlsx', null), null);
});

test('el nombre: sin rutas, con su extensión y sin pisarse', () => {
	const t = new Set<string>();
	assert.equal(nameFor('../../etc/foto.jpg', 'imagen', null, t), 'foto.jpg');
	assert.equal(nameFor('Foto.jpg', 'imagen', null, t), 'Foto (2).jpg');
	assert.equal(nameFor('captura', 'imagen', 'image/png', t), 'captura.png');
	assert.equal(nameFor('..', 'pdf', null, t), 'archivo.pdf');
});

test('la nota: lo nuevo, dónde está; lo antiguo, con su referencia', () => {
	const f = { ref: 'tg:3', name: 'cartel.jpg', size: '200 KB', seen: 'imagen' as const };
	assert.match(attachNote([{ ...f, open: 'cartel.jpg' }]), /archivos\/cartel\.jpg/);
	assert.match(attachNote([f]), /ver_archivo/);
	assert.match(attachNote([{ ...f, seen: null }]), /no lo puedes abrir/);
});
