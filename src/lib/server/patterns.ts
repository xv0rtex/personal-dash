// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Los patrones de verdad: junta tus hábitos, el sueño, el entreno, cómo dijiste que fue el día y lo que
// abres Instagram, y busca con pattern-rules.ts. El diario no entra nunca: ni se mira.
import { feature } from './features';
import { habitViews } from './habits';
import { findPatterns, opensChange, type Factor, type Pattern, type Series } from './pattern-rules';
import { addDays, localParts, localToDate } from '#lib/time.ts';

const isSleep = (name: string) => /sueño|dormir/i.test(name);
const SHORT_NIGHT = 390; // 6 h 30

export async function patterns(): Promise<Pattern[]> {
	const today = localParts().date;
	const from = addDays(today, -84);
	const out: Pattern[] = [];
	const factors: Factor[] = [];
	let series: Series[] = [];
	if (feature('habitos')) {
		const views = habitViews();
		series = views.map((h) => {
			const cells = h.history.filter((c) => c.date < today && !c.off && !c.future);
			// Lo de antes de empezar no cuenta como fallo
			const first = cells.findIndex((c) => c.done);
			return { id: h.id, name: h.name, weekly: !!h.weekly, days: first < 0 ? [] : cells.slice(first).map((c) => ({ date: c.date, done: !!c.done })) };
		});
		const sleep = views.find((h) => isSleep(h.name) && h.kind === 'time');
		if (sleep) {
			const nights = sleep.history.filter((c) => c.date >= from && c.value);
			factors.push({ key: 'sueno', yes: 'cuando duerme menos de 6 h 30', no: 'cuando duerme más', skip: sleep.id, days: new Map(nights.map((c) => [c.date, c.value! < SHORT_NIGHT])) });
		}
		const { moods } = await import('./tars');
		const said = moods(localToDate(from, '00:00').getTime(), localToDate(today, '00:00').getTime());
		factors.push({ key: 'animo', yes: 'los días que dice que han ido bien', no: 'los demás', days: new Map(said.map((m) => [m.date, m.mood === 'bien'])) });
	}
	if (feature('freno')) {
		const { frenoStats } = await import('./freno');
		for (const f of frenoStats()) {
			const p = opensChange(f.app, f.name, f.week, f.before);
			if (p) out.push(p);
		}
	}
	return [...out, ...findPatterns(series, factors, today)].sort((a, b) => b.strength - a.strength);
}

/** Para TARS en el chat */
export async function patternsForClaude(): Promise<string> {
	const p = await patterns();
	if (!p.length) return 'Aún no se ve ningún patrón claro: hacen falta más semanas de datos o no hay diferencias grandes. No te inventes ninguno.';
	return JSON.stringify(p.slice(0, 10).map((x) => ({ que: x.title, datos: x.facts, claridad: x.strength >= 0.7 ? 'muy clara' : 'clara' })));
}
