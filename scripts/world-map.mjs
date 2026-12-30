// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Genera src/lib/world-map.json: el mapa del mundo de los viajes (Natural Earth 1:50m, dominio público).
// Solo hace falta repetirlo si cambia el mapa:
//   npm i --no-save world-atlas@2 topojson-client@3 && node scripts/world-map.mjs
//
// Cada país es [código ISO numérico, trazado SVG] en Mercator, sobre un mundo de 10.000 de ancho.
// Los trazados van en enteros y relativos, para que el archivo pese poco.
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';

const W = 10_000;
const MAX_LAT = 83;
const require = createRequire(import.meta.url);
const topo = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));

const project = ([lng, lat]) => {
	const f = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
	return [Math.round(((lng + 180) / 360) * W), Math.round(W / 2 - (W * Math.log(Math.tan(Math.PI / 4 + f / 2))) / (2 * Math.PI))];
};

/** Lo que cruza la línea de cambio de fecha (Chukotka, Fiyi) va dos veces, una a cada lado del mapa */
function unwrap(points) {
	let shift = 0;
	const p = points.map(([lng, lat], i) => {
		const step = i ? lng - points[i - 1][0] : 0;
		if (step > 180) shift -= 360;
		if (step < -180) shift += 360;
		return [lng + shift, lat];
	});
	const lngs = p.map((q) => q[0]);
	const moved = (n) => p.map(([lng, lat]) => [lng + n, lat]);
	if (Math.max(...lngs) > 180) return [p, moved(-360)];
	if (Math.min(...lngs) < -180) return [p, moved(360)];
	return [p];
}

function ring(points) {
	const p = points.map(project).filter((q, i, a) => !i || q[0] !== a[i - 1][0] || q[1] !== a[i - 1][1]);
	if (p.length < 4) return '';
	let [x, y] = p[0];
	let d = `M${x} ${y}l`;
	for (const [a, b] of p.slice(1, -1)) {
		d += `${a - x} ${b - y} `;
		[x, y] = [a, b];
	}
	return `${d.trim()}z`;
}

const out = [];
for (const f of feature(topo, topo.objects.countries).features) {
	if (f.properties.name === 'Antarctica') continue;
	const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
	const d = polys.flat().flatMap(unwrap).map(ring).join('');
	if (d) out.push([f.id ?? f.properties.name, d]);
}
const file = new URL('../src/lib/world-map.json', import.meta.url);
writeFileSync(file, JSON.stringify(out));
console.log(`${out.length} países, ${Math.round(readFileSync(file).length / 1024)} KB`);
