// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestFilm, isPoster, toFilm } from './film-rules.ts';

test('de TMDB a la ficha: director, duración y año', () => {
	const f = toFilm({ id: 1, title: 'El viaje de Chihiro', original_title: '千と千尋の神隠し', release_date: '2001-07-20', runtime: 125, poster_path: '/chihiro1.jpg', credits: { crew: [{ job: 'Producer', name: 'Toshio Suzuki' }, { job: 'Director', name: 'Hayao Miyazaki' }, { job: 'Director', name: 'Hayao Miyazaki' }] } });
	assert.deepEqual(f, { id: 1, title: 'El viaje de Chihiro', original: '千と千尋の神隠し', year: 2001, author: 'Hayao Miyazaki', minutes: 125, poster: '/chihiro1.jpg' });
	assert.deepEqual(toFilm({ id: 2, title: 'Dune', original_title: 'Dune', release_date: '', runtime: 0 }), { id: 2, title: 'Dune', original: null, year: null, author: null, minutes: null, poster: null });
});

test('de la carátula solo vale un nombre de archivo de TMDB', () => {
	assert.ok(isPoster('/1E5baAaEse26fej7uHcjOgEE2t2.jpg'));
	for (const x of ['', 'abc.jpg', '/../a.jpg', '//otro.com/a.jpg', '/a.svg', '/a.jpg?x', '/a/b.jpg', null, 3]) assert.ok(!isPoster(x), String(x));
});

test('solo completa si el título coincide, y distingue por director', () => {
	const films = [
		{ id: 1, title: 'Dune', original: null, year: 2021, author: 'Denis Villeneuve', minutes: 155, poster: null },
		{ id: 2, title: 'Dune', original: null, year: 1984, author: 'David Lynch', minutes: 137, poster: null },
		{ id: 3, title: 'La llegada', original: 'Arrival', year: 2016, author: 'Denis Villeneuve', minutes: 116, poster: null }
	];
	assert.equal(bestFilm(films, 'dune')?.id, 1);
	assert.equal(bestFilm(films, 'Dune', 'Lynch')?.id, 2);
	assert.equal(bestFilm(films, 'Dune', 'Nolan'), null);
	assert.equal(bestFilm(films, 'arrival')?.id, 3);
	assert.equal(bestFilm(films, 'La lleg'), null);
});
