// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Regalos: lo que comparten la web y el servidor
export const GIFT_STATUSES = ['idea', 'comprado', 'regalado', 'descartado'] as const;
export type GiftStatus = (typeof GIFT_STATUSES)[number];
export const GIFT_STATUS_LABEL: Record<GiftStatus, string> = { idea: 'Idea', comprado: 'Comprado', regalado: 'Regalado', descartado: 'Descartado' };
/** Ocasiones con fecha fija (las demás, libres) */
export const OCCASIONS = ['Navidad', 'Reyes', 'Cumpleaños', 'San Valentín', 'Aniversario', 'Otro'] as const;

export type GiftPerson = { id: number; name: string; notes: string | null; birthday: string | null; created_at: number };
export type Gift = {
	id: number;
	person_id: number | null;
	title: string;
	link: string | null;
	image: string | null;
	price: number | null;
	notes: string | null;
	occasion: string | null;
	status: GiftStatus;
	created_at: number;
	updated_at: number;
};
/** La próxima ocasión con fecha: Navidad, Reyes, San Valentín o un cumpleaños */
export type GiftOccasion = { key: string; label: string; date: string; days: number; people: number; ideas: number; bought: number; budget: number; eventId?: number };
/** Una fecha que apuntas tú: `date` es «MM-DD» si se repite cada año o «AAAA-MM-DD» si es una sola vez */
export type GiftEvent = { id: number; name: string; date: string; person_id: number | null; created_at: number };
