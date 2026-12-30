// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Lo que va haciendo Claude Code mientras responde (chat limpio y taller), como en la app de
// Claude: «Leyendo ventas.xlsx», «Ejecutando un script»… y su lista de tareas si la hace.

export type Step = {
	/** tool: usa una herramienta · text: lo que va contando · think: lo que piensa */
	k: 'tool' | 'text' | 'think';
	/** Lo que se enseña */
	t: string;
	/** Qué herramienta (para el icono): bash, read, write, search, web, todo, agent… */
	i?: string;
	/** Segundos desde que empezó */
	s: number;
	/** La herramienta falló */
	err?: boolean;
	/** Más detalle (el comando entero, la URL…) */
	d?: string;
};

export type Todo = { content: string; status: 'pending' | 'in_progress' | 'completed'; activeForm?: string };

export type Progress = {
	steps: Step[];
	todos: Todo[] | null;
	/** Lo que está haciendo ahora mismo (la última herramienta o tarea en curso) */
	now: string | null;
};

export const emptyProgress = (): Progress => ({ steps: [], todos: null, now: null });

export const STEP_ICON: Record<string, string> = {
	bash: 'terminal',
	read: 'file-text',
	write: 'edit',
	search: 'search',
	web: 'globe',
	todo: 'check',
	agent: 'sparkle',
	tool: 'sliders'
};
