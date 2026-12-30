// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Estado de interfaz compartido entre componentes.
import type { Project } from '#lib/server/projects.ts';
import type { TodoItem } from '#lib/server/reminders.ts';

export type TodoListRef = { id: string; name: string };
type Toast = { id: number; text: string; kind: 'ok' | 'error' };

class UI {
	toasts = $state<Toast[]>([]);
	assistantOpen = $state(false);
	assistantDraft = $state('');
	/** Una pregunta de TARS que se va a contestar: abre una conversación que empieza con ella */
	assistantOpener = $state('');
	quickAddOpen = $state(false);
	/** Una conversación guardada que hay que abrir en el panel de Claude (desde la búsqueda) */
	openChatId = $state<string | null>(null);
	/** Ocultar las cantidades de dinero (el ojo de Gastos). Se recuerda en una cookie de este navegador. */
	hideMoney = $state(false);
	eventDialog = $state<null | { mode: 'new'; date?: string; title?: string; time?: string } | { mode: 'edit'; event: EventLike }>(null);
	projectDialog = $state<null | { mode: 'new'; title?: string; status?: Project['status']; area?: Project['area'] } | { mode: 'edit'; project: Project }>(null);
	todoDialog = $state<
		| null
		| { mode: 'new'; lists: TodoListRef[]; summary?: string; list?: string; due?: string | null }
		| { mode: 'edit'; lists: TodoListRef[]; list: string; item: TodoItem }
	>(null);

	toast(text: string, kind: Toast['kind'] = 'ok') {
		const id = Date.now() + Math.random();
		this.toasts.push({ id, text, kind });
		setTimeout(() => (this.toasts = this.toasts.filter((t) => t.id !== id)), 4000);
	}

	error(e: unknown) {
		this.toast(e instanceof Error ? e.message : String(e), 'error');
	}

	toggleMoney() {
		this.hideMoney = !this.hideMoney;
		document.cookie = `vida_ocultar=${this.hideMoney ? '1' : '0'}; path=/; max-age=31536000; SameSite=Lax`;
	}

	answer(question: string) {
		this.assistantOpener = question;
		this.assistantOpen = true;
	}

	ask(text = '') {
		this.assistantDraft = text;
		this.assistantOpen = true;
	}
}

export type EventLike = {
	id: string;
	calendarId: string;
	title: string;
	start: string;
	end: string;
	allDay: boolean;
	location: string | null;
	description: string | null;
};

export const ui = new UI();

/** Renderiza **negrita** de forma segura (escapa todo lo demás). */
export function boldMd(text: string): string {
	const esc = text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
	return esc.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\n/g, '<br>');
}
