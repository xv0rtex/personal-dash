// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { redirect } from '@sveltejs/kit';

// Antes libros y pelis iban juntos aquí
export const load = () => redirect(308, '/objetivos/libros');
