// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import { error, json } from '@sveltejs/kit';
import { addAccount, listAccounts, type AccountInput } from '#lib/server/mail.ts';
import { encryptionReady } from '#lib/server/secret.ts';
import { body, errMsg } from '#lib/server/http.ts';

export async function GET() {
	return json({ accounts: listAccounts(), encryption: encryptionReady() });
}

// Comprueba que entra antes de guardarla; la contraseña se guarda cifrada y no se devuelve nunca
export async function POST({ request }) {
	if (!encryptionReady()) error(400, 'Falta ENCRYPTION_KEY en el .env (openssl rand -hex 32)');
	const b = await body<AccountInput>(request);
	if (typeof b.email !== 'string' || typeof b.password !== 'string') error(400, 'Faltan el correo o la contraseña');
	try {
		const account = await addAccount(b);
		// Que se clasifique ya lo que tiene, sin esperar a la siguiente ronda
		import('#lib/server/mail-classify.ts').then((m) => m.classifyNew()).catch(() => {});
		return json({ account });
	} catch (e) {
		error(400, errMsg(e));
	}
}
