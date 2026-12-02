import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { APICallError } from 'ai';
import { ScriptedModel, resolveProfile } from '@src/llm';
import { appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { AgentLoop } from '../loop';
import { toolsForRun } from '../tools';
import { FakeHost, FakeLayer } from '../testing/fake-layer';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('Lane-1 fast model fallback', () => {
  it('falls back transparently to the primary default model when fastModel errors mid-run', async () => {
    const c = await createConversation({ mode: 'ask' });
    await appendEntry(c.id, {
      type: 'message',
      message: { role: 'user', parts: [{ type: 'text', text: 'Check the leading scorer' }] },
    });

    const primary = new ScriptedModel([
      { toolCalls: [{ name: 'click', input: { target: { ref: 'a1' } }, id: 'c1' }] },
      { toolCalls: [{ name: 'done', input: { outcome: 'success', summary: 'Found the scorer.' }, id: 'd1' }] },
    ]);
    const brokenFast = new ScriptedModel([
      {
        error: new APICallError({
          message: 'Authentication failed. Create an API key and set in AI_GATEWAY_API_KEY',
          url: 'https://ai-gateway.vercel.sh/v1/chat/completions',
          requestBodyValues: {},
          statusCode: 401,
          isRetryable: false,
        }),
      },
    ]);

    const loop = new AgentLoop({
      conversationId: c.id,
      runId: 'r-fallback',
      model: {
        ref: { providerId: 'gemini', model: 'gemini-2.5-pro' },
        chat: primary.chat(),
        profile: resolveProfile({ kind: 'gemini', modelName: 'gemini-2.5-pro' }),
        reasoning: 'none',
      },
      fastModel: {
        ref: { providerId: 'gw', model: 'google/gemini-2.5-flash' },
        chat: brokenFast.chat(),
        profile: resolveProfile({ kind: 'vercel-ai-gateway', modelName: 'google/gemini-2.5-flash' }),
        reasoning: 'none',
      },
      system: 'sys',
      tools: toolsForRun({ disabled: ['hover'], vision: false }),
      layer: new FakeLayer(),
      host: new FakeHost(),
      signal: new AbortController().signal,
      emit: () => undefined,
      turnCap: 10,
    });

    const end = await loop.run();
    expect(end.status).toBe('done');
    expect(brokenFast.calls.length).toBe(1);
    expect(primary.calls.length).toBe(2);
  });
});
