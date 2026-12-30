// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { db } from './db';
import { daysBetween, localParts } from '#lib/time.ts';

export type Countdown = { id: number; label: string; date: string; days: number };

export function listCountdowns(includePast = false): Countdown[] {
	const today = localParts().date;
	const rows = db.prepare('SELECT id, label, date FROM countdowns ORDER BY date').all() as Omit<Countdown, 'days'>[];
	return rows
		.map((r) => ({ ...r, days: daysBetween(today, r.date) }))
		.filter((r) => includePast || r.days >= 0);
}

export const addCountdown = (label: string, date: string) =>
	Number(db.prepare('INSERT INTO countdowns (label, date) VALUES (?, ?)').run(label, date).lastInsertRowid);

export const removeCountdown = (id: number) => db.prepare('DELETE FROM countdowns WHERE id = ?').run(id);
