// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// La hora de levantarse que te propone el atajo de las alarmas, antes de preguntarte (permiso calls).
//   GET → { at, time, date, text, summary, reason }. Solo mira: ni programa la llamada ni cuenta como acostarte.
import { v1 } from '#lib/server/api-v1.ts';
import { recommendWake } from '#lib/server/despertar.ts';

export const GET = v1('calls', () => recommendWake());
