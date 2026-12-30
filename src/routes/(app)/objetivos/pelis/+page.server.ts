// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';

// Libros, pelis y series van en la misma página. Esta dirección es de versiones anteriores
export const load = () => redirect(307, '/objetivos/libros');
