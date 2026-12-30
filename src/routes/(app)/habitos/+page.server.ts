// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';

// Hábitos ahora es Objetivos: los avisos y accesos directos de antes siguen llevando a su sitio
export function load() {
	redirect(307, '/objetivos');
}
