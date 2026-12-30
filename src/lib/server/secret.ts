// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Cifrado de secretos guardados en la base de datos (contraseñas del correo).
// AES-256-GCM con la clave de ENCRYPTION_KEY, que vive solo en el .env: con la base de datos
// sola (una copia, un backup) no se pueden leer. Cada valor lleva su IV aleatorio y va ligado a
// para qué es (aad): una contraseña copiada a otra cuenta no se descifra.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const VERSION = 'v1';

function key(): Buffer {
	const raw = (process.env.ENCRYPTION_KEY ?? '').trim();
	if (!raw) throw new Error('Falta ENCRYPTION_KEY en el .env (genera una con: openssl rand -hex 32)');
	let k: Buffer;
	if (/^[0-9a-f]{64}$/i.test(raw)) k = Buffer.from(raw, 'hex');
	else {
		k = Buffer.from(raw, 'base64');
		if (k.length !== 32) throw new Error('ENCRYPTION_KEY tiene que ser de 32 bytes: genera una con openssl rand -hex 32');
	}
	return k;
}

export const encryptionReady = (): boolean => {
	try {
		key();
		return true;
	} catch {
		return false;
	}
};

/** Para comprobar que la clave no ha cambiado (sin guardarla): huella corta */
export const keyFingerprint = () => createHash('sha256').update(key()).digest('hex').slice(0, 12);

export function encrypt(plain: string, aad: string): string {
	const iv = randomBytes(12);
	const c = createCipheriv('aes-256-gcm', key(), iv);
	c.setAAD(Buffer.from(aad, 'utf8'));
	const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
	return `${VERSION}:${Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64')}`;
}

export function decrypt(stored: string, aad: string): string {
	const [v, b64] = stored.split(':');
	if (v !== VERSION || !b64) throw new Error('Secreto con un formato desconocido');
	const buf = Buffer.from(b64, 'base64');
	const d = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
	d.setAAD(Buffer.from(aad, 'utf8'));
	d.setAuthTag(buf.subarray(12, 28));
	try {
		return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8');
	} catch {
		throw new Error('No se puede descifrar: ¿ha cambiado ENCRYPTION_KEY? Vuelve a poner la contraseña de la cuenta.');
	}
}
