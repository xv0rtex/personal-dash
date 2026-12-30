// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { body, errMsg, isDate, str } from '#lib/server/http.ts';
import { deleteRun, planOp, removePlan, savePlan, saveRun } from '#lib/server/run.ts';
import { type Feel, type Level } from '#lib/server/run-rules.ts';
import { addDays, localParts } from '#lib/time.ts';

/** El plan: desde cuándo, desde qué nivel, qué días y para qué carrera */
export async function PUT({ request }) {
	const b = await body(request);
	const today = localParts().date;
	if (!isDate(b.start)) error(400, 'Pon la fecha en que empiezas');
	if (b.start < addDays(today, -366) || b.start > addDays(today, 366)) error(400, 'Empieza en algún momento de este año o del que viene');
	const days = [...new Set(Array.isArray(b.days) ? b.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : [])].sort((x, y) => x - y);
	if (days.length !== 3) error(400, 'Elige tres días para correr');
	const long = Number(b.long);
	if (!days.includes(long)) error(400, 'La tirada larga va en uno de los tres días');
	const race = b.race ? b.race : null;
	if (race !== null && !isDate(race)) error(400, 'La fecha de la carrera no vale');
	const start = b.start;
	if (race !== null && (race < today || race <= start)) error(400, 'La carrera tiene que ser después de empezar');
	if (race !== null && race > addDays(start, 731)) error(400, 'Esa carrera queda a más de dos años');
	const level = ['cero', '5k', '10k'].includes(b.level as string) ? (b.level as Level) : 'cero';
	savePlan({ start, level, days: days as [number, number, number], long, race, raceName: str(b.raceName, 80) });
	return json({ ok: true });
}

const amount = (v: unknown, max: number, what: string): number | null => {
	if (v === null || v === undefined || v === '') return null;
	const n = Number(v);
	if (!(n > 0 && n <= max)) error(400, `Revisa ${what}`);
	return Math.round(n * 100) / 100;
};

/** Una carrera. La de un día que ya tenías la cambia. */
export async function POST({ request }) {
	const b = await body(request);
	if (!isDate(b.date) || b.date > localParts().date) error(400, 'Pon el día en que has corrido, hoy o antes');
	const feel = ['facil', 'bien', 'dura', 'molestias'].includes(b.feel as string) ? (b.feel as Feel) : null;
	saveRun({ date: b.date, km: amount(b.km, 100, 'los kilómetros'), minutes: amount(b.minutes, 1000, 'los minutos'), feel });
	return json({ ok: true });
}

export async function DELETE({ request }) {
	const b = await body(request);
	if (!isDate(b.date)) error(400, 'Falta el día');
	deleteRun(b.date);
	return json({ ok: true });
}

export async function PATCH({ request }) {
	const b = await body(request);
	if (b.op === 'quitar') {
		removePlan();
		return json({ text: 'Plan quitado. Tus carreras siguen guardadas' });
	}
	try {
		return json({ text: planOp(str(b.op, 20)).text });
	} catch (e) {
		error(400, errMsg(e));
	}
}
