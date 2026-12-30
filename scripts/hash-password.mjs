// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Genera el valor de LOGIN_PASSWORD_HASH para el .env.
//   npm run password                        (te la pide sin mostrarla)
//   docker compose exec vida npm run password
import { randomBytes, scryptSync } from 'node:crypto';
import { createInterface } from 'node:readline';

function ask(q) {
	return new Promise((resolve) => {
		const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
		rl._writeToOutput = (s) => rl.output.write(s.includes(q) ? s : '');
		rl.question(q, (a) => {
			rl.close();
			process.stdout.write('\n');
			resolve(a);
		});
	});
}

const pw = process.argv[2] ?? (await ask('Contraseña: '));
if (!process.argv[2] && (await ask('Repítela: ')) !== pw) {
	console.error('No coinciden.');
	process.exit(1);
}
if (pw.length < 12) console.warn('Aviso: mejor 12 caracteres o más.');
const salt = randomBytes(16);
const hash = scryptSync(pw, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
console.log(`\nLOGIN_PASSWORD_HASH=scrypt:${salt.toString('base64url')}:${hash.toString('base64url')}`);
