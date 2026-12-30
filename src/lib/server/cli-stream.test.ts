// © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StreamTracker } from './cli-stream.ts';

const feed = (t: StreamTracker, ...evs: unknown[]) => evs.forEach((e) => t.feed(`${JSON.stringify(e)}\n`));
const ev = (event: unknown, id = 'm1') => ({ type: 'stream_event', event, api_message_id: id });
const start = (id: string) => ev({ type: 'message_start', message: { id, model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 5000 } } }, id);

test('consumo: cortado tras una respuesta entera, cuenta lo escrito de verdad', () => {
	const t = new StreamTracker();
	feed(t, start('m1'), { type: 'assistant', message: { id: 'm1', model: 'claude-haiku-5-5', content: [], usage: { input_tokens: 100, output_tokens: 1 } } }, ev({ type: 'message_delta', usage: { output_tokens: 80 } }));
	assert.deepEqual(t.spent(), { 'claude-haiku-5-5': { inputTokens: 100, outputTokens: 80, cacheReadInputTokens: 5000, cacheCreationInputTokens: 0 } });
});

test('consumo: cortado a mitad de una frase, lo escrito hasta ahí, y suma los mensajes', () => {
	const t = new StreamTracker();
	feed(t, start('m1'), ev({ type: 'message_delta', usage: { output_tokens: 80 } }), start('m2'), ev({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x'.repeat(40) } }, 'm2'));
	assert.equal(t.spent()?.['claude-haiku-5-5'].outputTokens, 90);
	assert.equal(t.spent()?.['claude-haiku-5-5'].inputTokens, 200);
});

test('consumo: si termina, manda lo que dice Claude Code', () => {
	const t = new StreamTracker();
	feed(t, start('m1'), { type: 'result', modelUsage: { 'claude-haiku-5-5': { inputTokens: 7, outputTokens: 9, costUSD: 0.1 } } });
	assert.equal(t.spent()?.['claude-haiku-5-5'].costUSD, 0.1);
	assert.equal(new StreamTracker().spent(), null);
});
