// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { inbox, inboxItem } from '#lib/server/inbox.ts';

// ?ver=<id>: el aviso que has tocado en el móvil, arriba y con sus botones
export const load = ({ url }) => ({ inbox: inbox(), focus: inboxItem(Number(url.searchParams.get('ver'))) });
