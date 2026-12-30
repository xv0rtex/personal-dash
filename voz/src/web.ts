// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
// Llamada desde la web: el navegador detecta cuándo hablas y manda cada frase en
// PCM a 16 kHz; recibe mensajes JSON y la voz de Claude en PCM a 24 kHz.
import type { WebSocket } from 'ws';
import { Call, type Link } from './call.js';
import { LiveStt } from './stt-live.js';
import { Recorder, toI16 } from './record.js';

const RATE = 16000;

export function webCall(ws: WebSocket): Call {
	const send = (data: string | Buffer) => {
		if (ws.readyState === ws.OPEN) ws.send(data);
	};
	// Grabación: como el navegador, solo suena el turno activo; uno nuevo corta el anterior
	const rec = new Recorder(RATE);
	let recTurn = -1;
	const link: Link = {
		voiceFormat: 'pcm_24000',
		via: 'web',
		event: (m) => {
			if (m.type === 'turn' && Number(m.id) !== recTurn) {
				rec.cut();
				recTurn = Number(m.id);
			}
			send(JSON.stringify(m));
		},
		audio: (turn, pcm) => {
			if (turn === recTurn) rec.voice(toI16(pcm), 24000);
			// Cada trozo va con el número de turno delante, para descartar lo de respuestas interrumpidas
			const head = Buffer.alloc(4);
			head.writeUInt32LE(turn, 0);
			send(Buffer.concat([head, pcm]));
		},
		close: () => setTimeout(() => ws.close(1000, 'fin'), 200)
	};
	const call = new Call(link);
	const live = new LiveStt('web');
	// Mientras parece que hablas, Claude no empieza frases nuevas; si el navegador no confirma
	// en 600 ms que es voz (ruido de fondo), se suelta para no quedarse parado.
	let holding = false;
	let holdTimer: NodeJS.Timeout | null = null;
	const unhold = () => {
		if (holdTimer) clearTimeout(holdTimer);
		holdTimer = null;
		if (holding) call.cancelUtterance();
		holding = false;
	};

	let utter: Buffer[] | null = null;
	let bytes = 0;

	ws.on('message', (data, isBinary) => {
		if (isBinary) {
			if (!utter) return;
			const buf = data as Buffer;
			bytes += buf.length;
			if (bytes > RATE * 2 * 60) return; // máximo un minuto por frase
			utter.push(Buffer.from(buf));
			live.push(buf, RATE);
			return;
		}
		let m: { type?: string; text?: unknown; voiced?: unknown };
		try {
			m = JSON.parse(String(data));
		} catch {
			return;
		}
		switch (m.type) {
			case 'start':
				call.start().catch((e) => {
					console.error('[llamada]', e);
					call.end('no se pudo empezar');
				});
				return;
			case 'ping':
				// El navegador comprueba que la conexión sigue viva (y así ningún proxy la cierra por inactividad)
				return send(JSON.stringify({ type: 'pong' }));
			case 'utt_start':
				unhold(); // la anterior quedó a medias
				utter = [];
				bytes = 0;
				live.begin();
				holding = true;
				call.listening();
				holdTimer = setTimeout(() => {
					holdTimer = null;
					unhold();
				}, 600);
				return;
			case 'utt_confirm':
				// El navegador ya sabe que es voz: se retiene hasta que acabes
				if (holdTimer) clearTimeout(holdTimer);
				holdTimer = null;
				if (utter && !holding) {
					holding = true;
					call.listening();
				}
				return;
			case 'utt_cancel':
				live.cancel();
				unhold();
				utter = null;
				return;
			case 'utt_end': {
				const chunks = utter;
				utter = null;
				if (holdTimer) clearTimeout(holdTimer);
				holdTimer = null;
				if (!chunks) return;
				if (!holding) call.listening();
				holding = false;
				const pcm = Buffer.concat(chunks);
				rec.utterance(toI16(pcm), RATE);
				call.utterance(pcm, RATE, live.on ? live.finish() : null, Number(m.voiced) || 0);
				return;
			}
			case 'interrupt':
				rec.cut();
				recTurn = -1;
				return call.interrupt();
			case 'text':
				return call.text(String(m.text ?? ''));
			case 'key':
				// Mismas teclas que en el teléfono: 1 Haiku, 2 Sonnet, 3 Opus, 9 organizar los próximos días
				call?.pressKey(String((m as { digit?: unknown }).digit ?? ''));
				return;
			case 'hangup':
				return call.end('colgada');
		}
	});
	ws.on('close', (code, reason) => {
		live.close();
		rec.save(call.usageRef, { via: 'web' });
		if (!call.ended && code !== 1000) console.log(`[llamada] conexión cerrada (${code}${reason.length ? ` ${reason}` : ''})`);
		call.end('colgada', false);
	});
	ws.on('error', (e) => {
		console.error('[llamada] error de WebSocket:', e.message);
		call.end('error de conexión', false);
	});
	return call;
}
