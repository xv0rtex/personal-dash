// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestBook, bestWork, bookCoverUrl, cleanTitle, isBookCover, mergeBooks, ownCover, pagesOf } from './book-rules.ts';

const art = (n: string) => `https://is1-ssl.mzstatic.com/image/thumb/Publication126/v4/ab/cd/${n}.jpg/100x100bb.jpg`;
const bases = { apple: 'https://{host}.mzstatic.com', open: 'https://covers.openlibrary.org' };

test('junta las dos fuentes: solo con portada, sin repetir y el que se llama igual delante', () => {
	const books = mergeBooks(
		'dune',
		[
			{ trackName: 'Resumen de Dune', artistName: 'Otro', artworkUrl100: art('r') },
			{ trackName: 'Dune (Las crónicas de Dune 1)', artistName: 'Frank Herbert', artworkUrl100: art('a') },
			{ trackName: 'Dune', artistName: 'Frank Herbert', artworkUrl100: art('a') },
			{ trackName: 'Dune', artistName: 'Sin portada' }
		],
		[{ title: 'Dune Messiah', author_name: ['Frank Herbert'], cover_i: 7, editions: { docs: [{ title: 'El mesías de Dune', cover_i: 8 }] } }, { title: 'Dune', cover_i: -1 }]
	);
	assert.deepEqual(books.map((b) => [b.title, b.poster]), [
		['Dune', 'apple:is1-ssl/Publication126/v4/ab/cd/a.jpg'],
		['El mesías de Dune', 'ol:8'],
		['Resumen de Dune', 'apple:is1-ssl/Publication126/v4/ab/cd/r.jpg']
	]);
	assert.equal(books[1].original, 'Dune Messiah');
});

test('a igual título, primero la edición española', () => {
	const books = mergeBooks('Dune', [{ trackName: 'Dune', artworkUrl100: art('9781101658055.d') }, { trackName: 'Dune (Las crónicas de Dune 1)', artworkUrl100: art('9788466353779') }], []);
	assert.deepEqual(books.map((b) => b.poster.includes('97884')), [true, false]);
});

test('la portada solo puede salir de sus servidores', () => {
	assert.equal(bookCoverUrl('ol:12', true, bases), 'https://covers.openlibrary.org/b/id/12-M.jpg?default=false');
	assert.equal(bookCoverUrl('apple:is1-ssl/Publication126/v4/a.jpg', false, bases), 'https://is1-ssl.mzstatic.com/image/thumb/Publication126/v4/a.jpg/600x900bb.jpg');
	for (const x of ['', 'ol:0', 'ol:1/2', 'apple:evil.com/a/b.jpg', 'apple:is1-ssl/../a.jpg', 'apple:is1-ssl/a/%2e%2e/b.jpg', 'apple:is1-ssl//a.jpg', 'apple:is1-ssl/a/b.jpg?x', 'apple:is1-ssl/a/b.jpg#x', '/abc.jpg', 'https://a.com/b.jpg', null, 3]) assert.ok(!isBookCover(x), String(x));
});

test('tu foto lleva el libro del que es', () => {
	assert.equal(ownCover('foto:12:1798000000000'), 12);
	for (const x of ['foto:12', 'foto:a:1', 'foto:0:1', 'ol:1', '', null]) assert.equal(ownCover(x), null);
});

test('sin preguntar, solo si es el mismo libro', () => {
	const b = (title: string, author: string | null, original: string | null = null) => ({ title, author, original, poster: 'ol:1' });
	const books = [b('Sapiens. De animales a dioses', 'Yuval Noah Harari'), b('El problema de los tres cuerpos', 'Liu Cixin', 'The Three-Body Problem'), b('Dune. La novela gráfica', 'Brian Herbert'), b('Dune', 'Frank Herbert')];
	assert.equal(bestBook(books, 'sapiens')?.author, 'Yuval Noah Harari');
	assert.equal(bestBook(books, 'El problema de los tres cuerpos', 'Cixin Liu')?.author, 'Liu Cixin');
	assert.equal(bestBook([b('Los tres cuerpos', '刘慈欣')], 'Los tres cuerpos', 'Cixin Liu')?.author, '刘慈欣');
	assert.equal(bestBook(books, 'the three body problem')?.author, 'Liu Cixin');
	assert.equal(bestBook(books, 'Dune')?.author, 'Frank Herbert');
	assert.equal(bestBook(books, 'Dune', 'Isaac Asimov'), null);
	assert.equal(bestBook(books, 'Dun'), null);
});

test('quita la saga del título, no el título', () => {
	assert.equal(cleanTitle('Dune (Nueva edición) (Las crónicas de Dune 1)'), 'Dune');
	assert.equal(cleanTitle('Hijos De Dune/Children of Dune'), 'Hijos De Dune');
	assert.equal(cleanTitle('Proyecto Hail Mary [Paperback] Weir, Andy'), 'Proyecto Hail Mary');
	assert.equal(cleanTitle('[REC]'), '[REC]');
	assert.equal(cleanTitle('22/11/63'), '22/11/63');
	assert.equal(cleanTitle('(Casi) todo'), '(Casi) todo');
	assert.equal(cleanTitle('(Sin título)'), '(Sin título)');
});

test('páginas: la edición de la portada, si es creíble, o las habituales en España', () => {
	const ed = (title: string, number_of_pages: number | undefined, isbn: string, cover = 0, lang = 'spa') => ({ title, number_of_pages, isbn_13: [isbn], covers: cover ? [cover] : [], languages: [{ key: `/languages/${lang}` }] });
	const junco = [ed('El infinito en un junco', 192, '9788419399151', 5), ed('El infinito en un junco', 600, '9788466358293', 6), ed('El infinito en un junco', 452, '9788417860790', 7), ed('Papyrus', 464, '9780593318898', 8, 'eng')];
	assert.equal(pagesOf(junco, 'El infinito en un junco', 'ol:7'), 452);
	assert.equal(pagesOf(junco, 'El infinito en un junco', 'ol:6'), 600);
	assert.equal(pagesOf(junco, 'El infinito en un junco', 'ol:5'), 452);
	assert.equal(pagesOf(junco, 'El infinito en un junco', 'apple:is1-ssl/a/b.jpg'), 452);
	assert.equal(pagesOf([ed('Dune (Spanish Edition)', 256, '9786073194648'), ed('Dune', 784, '9788466353779'), ed('Dune. Novela gráfica', 176, '9788418037016')], 'Dune'), 784);
	assert.equal(pagesOf([ed('Dune', 604, '9780441013593', 0, 'eng')], 'Dune', null, 605), 605);
	assert.equal(pagesOf([], 'Dune'), null);
});

test('la obra es la de la portada o la que se llama igual', () => {
	const docs = [{ key: '/works/A', title: 'Dune Messiah', author_name: ['Frank Herbert'], cover_i: 3 }, { key: '/works/B', title: 'Dune', author_name: ['Frank Herbert'], editions: { docs: [{ title: 'Dune / Dune', cover_i: 4 }] } }];
	assert.equal(bestWork(docs, 'Dune', 'Frank Herbert')?.key, '/works/B');
	assert.equal(bestWork(docs, 'otra cosa', null, 'ol:3')?.key, '/works/A');
	assert.equal(bestWork(docs, 'Dune', 'Isaac Asimov'), null);
});
