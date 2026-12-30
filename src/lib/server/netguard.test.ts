// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Tests de netguard: nada de la red local, ni directo ni por DNS ni por redirección
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { fetchPublic, isPrivateIp } from './netguard.ts';

test('IPs privadas, locales y reservadas', () => {
	for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.10', '172.16.0.1', '172.31.255.255', '169.254.169.254', '100.64.0.7', '0.0.0.0', '224.0.0.1', '::1', '::', 'fd12::1', 'fe80::1', '::ffff:192.168.1.1', '::ffff:7f00:1', '::ffff:c0a8:10a', '::7f00:1', '2002:7f00:1::', '64:ff9b::a00:1', '[::1]', 'no-es-ip'])
		assert.equal(isPrivateIp(ip), true, ip);
	for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2a00:1450:4003::200e', '::ffff:8.8.8.8', '::ffff:808:808', '2606:4700::1111']) assert.equal(isPrivateIp(ip), false, ip);
});

test('fetchPublic no entra en la red local (directo, por nombre ni redirigido)', async () => {
	const srv = createServer((req, res) => {
		if (req.url === '/salto') {
			res.writeHead(302, { location: 'http://127.0.0.1:1/' });
			return res.end();
		}
		res.end('dentro');
	});
	await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
	const port = (srv.address() as { port: number }).port;
	try {
		for (const u of [`http://127.0.0.1:${port}/`, `http://[::1]:${port}/`, `http://[::ffff:127.0.0.1]:${port}/`, `http://localhost:${port}/`, `http://router.lan/`, `http://0x7f000001:${port}/`, `http://2130706433:${port}/`, 'file:///etc/passwd'])
			await assert.rejects(fetchPublic(u), Error, u);
		// Un nombre que resuelve a una IP local (el propio nombre de la máquina suele estar en /etc/hosts)
		await assert.rejects(fetchPublic(`http://${hostname()}:${port}/`), Error, 'nombre que resuelve a la red local');
	} finally {
		srv.close();
	}
});
