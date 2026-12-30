// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// GET /api/v1/files/raw?path=… → el archivo tal cual (token con permiso «Archivos»)
import { v1 } from '#lib/server/api-v1.ts';
import { GET as raw } from '../../../files/raw/+server.ts';

export const GET = v1('files', (ev) => raw(ev as Parameters<typeof raw>[0]));
