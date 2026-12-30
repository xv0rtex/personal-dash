// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Copia en caliente de la base de datos (segura con la app en marcha).
//   docker compose exec vida node scripts/backup.mjs
// Deja el fichero en /data/backups dentro del volumen y borra los de más de 30 días.
import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const dataDir = process.env.DATA_DIR || './data';
const dir = join(dataDir, 'backups');
mkdirSync(dir, { recursive: true });
const file = join(dir, `vida-${new Date().toISOString().slice(0, 10)}.db`);
await new Database(join(dataDir, 'vida.db'), { readonly: true }).backup(file);
for (const f of readdirSync(dir)) {
	const p = join(dir, f);
	if (Date.now() - statSync(p).mtimeMs > 30 * 86400000) unlinkSync(p);
}
console.log('Copia creada:', file);
