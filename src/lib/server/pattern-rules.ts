// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Patrones en lo que haces: qué día se te cae un hábito, qué ha cambiado y qué va con qué. Todo son
// cuentas (no gasta IA) y solo salen con días de sobra y una diferencia clara: mejor callarse que
// ver cosas donde no las hay. Reglas sueltas, con pruebas en pattern-rules.test.ts.
export type Day = { date: string; done: boolean };
/** Solo los días que tocaba, del más viejo al más nuevo, sin contar hoy */
export type Series = { id: number; name: string; weekly: boolean; days: Day[] };
export type Factor = { key: string; yes: string; no: string; /** Con esto, ¿a qué hábitos no se mira? (él mismo) */ skip?: number; days: Map<string, boolean> };
export type Pattern = { key: string; title: string; facts: string; /** Lo clara que es la diferencia, de 0 a 1 */ strength: number; habit?: number; good?: boolean };

const WEEKDAYS = ['los lunes', 'los martes', 'los miércoles', 'los jueves', 'los viernes', 'los sábados', 'los domingos'];
const weekday = (date: string) => (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
const count = (d: Day[]) => ({ n: d.length, k: d.filter((x) => x.done).length });
const of = (x: { n: number; k: number }) => (x.n ? x.k / x.n : 0);
const pct = (x: { n: number; k: number }) => `${Math.round(of(x) * 100)} % (${x.k} de ${x.n})`;

/** Cuántas veces mayor es la diferencia que lo que saldría por casualidad */
export function zScore(a: { n: number; k: number }, b: { n: number; k: number }): number {
	if (!a.n || !b.n) return 0;
	const p = (a.k + b.k) / (a.n + b.n);
	const se = Math.sqrt(p * (1 - p) * (1 / a.n + 1 / b.n));
	return se ? (of(a) - of(b)) / se : 0;
}
const strength = (diff: number, z: number) => Math.min(1, Math.abs(diff) * 0.7 + Math.min(Math.abs(z), 5) * 0.08);

/** El día de la semana en que se te cae */
export function weekdaySlump(s: Series): Pattern | null {
	if (s.weekly) return null; // con meta semanal no toca ningún día en concreto
	const days = s.days.slice(-70);
	let best: Pattern | null = null;
	for (let w = 0; w < 7; w++) {
		const mine = count(days.filter((d) => weekday(d.date) === w));
		const rest = count(days.filter((d) => weekday(d.date) !== w));
		const diff = of(rest) - of(mine);
		const z = zScore(rest, mine);
		if (mine.n < 5 || rest.n < 15 || of(rest) < 0.5 || diff < 0.35 || z < 3) continue; // siete días a comparar: se pide más
		const p = { key: `patron:dia:${s.id}:${w}`, title: `${s.name}: se te cae ${WEEKDAYS[w]}`, facts: `Hábito «${s.name}»: ${WEEKDAYS[w]} lo cumple el ${pct(mine)}; el resto de días, el ${pct(rest)}.`, strength: strength(diff, z), habit: s.id };
		if (!best || p.strength > best.strength) best = p;
	}
	return best;
}

/** Las dos últimas semanas contra las seis de antes */
export function change(s: Series, today: string): Pattern | null {
	const ago = (n: number) => new Date(Date.parse(`${today}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
	const now = count(s.days.filter((d) => d.date >= ago(14)));
	const before = count(s.days.filter((d) => d.date >= ago(56) && d.date < ago(14)));
	const diff = of(now) - of(before);
	const z = zScore(now, before);
	if (now.n < 8 || before.n < 20 || Math.abs(z) < 2.6 || Math.abs(diff) < (s.weekly ? 0.2 : 0.3)) return null;
	const up = diff > 0;
	return {
		key: `patron:${up ? 'sube' : 'baja'}:${s.id}`,
		title: up ? `${s.name}: vas a más` : `${s.name}: vas a menos`,
		facts: `Hábito «${s.name}»: las dos últimas semanas, ${pct(now)} de los días; las seis anteriores, ${pct(before)}.`,
		strength: strength(diff, z),
		habit: s.id,
		good: up
	};
}

/** Qué va con qué: los días que se da algo, ¿cumples más o menos? */
export function links(series: Series[], factors: Factor[]): Pattern[] {
	const out: Pattern[] = [];
	for (const f of factors)
		for (const s of series) {
			if (f.skip === s.id) continue;
			const known = s.days.slice(-84).filter((d) => f.days.has(d.date));
			const yes = count(known.filter((d) => f.days.get(d.date)));
			const no = count(known.filter((d) => !f.days.get(d.date)));
			const diff = of(yes) - of(no);
			const z = zScore(yes, no);
			// Se miran muchas parejas a la vez: aquí se pide más, o saldrían casualidades
			if (yes.n < 7 || no.n < 7 || Math.abs(diff) < 0.35 || Math.abs(z) < 3) continue;
			out.push({
				key: `patron:con:${f.key}:${s.id}`,
				title: `${s.name}, ${diff > 0 ? 'mejor' : 'peor'} ${f.yes}`,
				facts: `Hábito «${s.name}»: ${f.yes} lo cumple el ${pct(yes)}; ${f.no}, el ${pct(no)}. Van a la vez, pero no está claro que lo uno cause lo otro.`,
				strength: strength(diff, z),
				habit: s.id
			});
		}
	return out;
}

/** Las veces al día que abres una app: esta semana contra la anterior */
export function opensChange(app: string, name: string, week: number | null, before: number | null): Pattern | null {
	if (week === null || before === null) return null;
	const diff = week - before;
	if (Math.max(week, before) < 5 || Math.abs(diff) < 3 || Math.abs(diff) < Math.max(before, 1) * 0.4) return null;
	const n = (x: number) => String(Math.round(x * 10) / 10).replace('.', ',');
	const up = diff > 0;
	return { key: `patron:app:${up ? 'sube' : 'baja'}:${app}`, title: up ? `${name}, cada vez más` : `${name}, cada vez menos`, facts: `Abre ${name} ${n(week)} veces al día esta semana; la anterior, ${n(before)}.`, strength: Math.min(1, 0.4 + Math.abs(diff) / Math.max(before, 5) / 2), good: !up };
}

export const findPatterns = (series: Series[], factors: Factor[], today: string): Pattern[] =>
	[...series.flatMap((s) => [weekdaySlump(s), change(s, today)]), ...links(series, factors)].filter((p): p is Pattern => p !== null).sort((a, b) => b.strength - a.strength);
