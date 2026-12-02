import { describe, expect, it } from 'vitest';
import {
  createModel,
  factsFrom,
  isCloudEndpoint,
  isVercelAiGateway,
  listModels,
  openAICompatibleBaseUrl,
  resolveProfile,
  streamTurn,
} from '../index';

describe('Vercel AI Gateway provider', () => {
  it('identifies both first-class vercel-ai-gateway and legacy ai-gateway.vercel.sh presets', () => {
    expect(isVercelAiGateway('vercel-ai-gateway')).toBe(true);
    expect(isVercelAiGateway('openai-compatible', 'https://ai-gateway.vercel.sh/v1')).toBe(true);
    expect(isVercelAiGateway('openai-compatible', 'https://api.openai.com/v1')).toBe(false);
    expect(isCloudEndpoint('vercel-ai-gateway')).toBe(true);
    expect(openAICompatibleBaseUrl('vercel-ai-gateway')).toBe('https://ai-gateway.vercel.sh/v1');
    expect(openAICompatibleBaseUrl('vercel-ai-gateway', 'https://custom-gw.example.com/v1/')).toBe(
      'https://custom-gw.example.com/v1',
    );
  });

  it('sends provider/model requests with Bearer key to https://ai-gateway.vercel.sh/v1/chat/completions', async () => {
    let seenUrl = '';
    let seenHeaders = null as Headers | null;
    let seenBody = null as Record<string, unknown> | null;
    const fakeFetch: typeof fetch = async (input, init) => {
      seenUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      seenHeaders = new Headers(init?.headers);
      seenBody = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      const sse =
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"role":"assistant","content":"ok"},"finish_reason":null}]}\n\n' +
        'data: {"id":"1","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\n' +
        'data: [DONE]\n\n';
      return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    };

    const chat = createModel(
      { kind: 'vercel-ai-gateway', modelName: 'google/gemini-2.5-flash', apiKey: 'vck_test_key_123' },
      { fetch: fakeFetch },
    );
    const result = await streamTurn({
      chat,
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Hi' }],
      retry: { attempts: 1, baseMs: 0, maxMs: 0 },
    });

    expect(result.error).toBeUndefined();
    expect(seenUrl).toBe('https://ai-gateway.vercel.sh/v1/chat/completions');
    expect(seenHeaders!.get('authorization')).toBe('Bearer vck_test_key_123');
    expect(seenHeaders!.get('x-title')).toBe('Citrus Browser');
    expect(seenBody?.model).toBe('google/gemini-2.5-flash');
  });

  it('lists tool-capable language models from /v1/models and hides embedding or non-tool models', async () => {
    let seenAuth = '';
    const fakeFetch: typeof fetch = async (_url, init) => {
      seenAuth = new Headers(init?.headers).get('authorization') ?? '';
      return new Response(
        JSON.stringify({
          data: [
            {
              id: 'google/gemini-2.5-flash',
              type: 'language',
              created: 1750000000,
              tags: ['vision', 'reasoning', 'tool-use'],
              supported_parameters: ['tools', 'reasoning'],
            },
            {
              id: 'openai/text-embedding-3-small',
              type: 'embedding',
              created: 1740000000,
              tags: [],
            },
            {
              id: 'anthropic/claude-haiku-4.5',
              type: 'language',
              created: 1760000000,
              tags: ['vision', 'tool-use'],
              supported_parameters: ['tools'],
            },
            {
              id: 'vendor/chat-only-no-tools',
              type: 'language',
              created: 1730000000,
              tags: ['vision'],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const list = await listModels({ kind: 'vercel-ai-gateway', apiKey: 'vck_test_key_123' }, fakeFetch);
    expect(seenAuth).toBe('Bearer vck_test_key_123');
    expect(list.models).toEqual(['anthropic/claude-haiku-4.5', 'google/gemini-2.5-flash']);
    expect(list.hidden).toEqual(['openai/text-embedding-3-small', 'vendor/chat-only-no-tools']);
  });

  it('extracts contextWindow, maxOutput, vision, and reasoning from Vercel AI Gateway model records', () => {
    const facts = factsFrom({
      id: 'google/gemini-2.5-flash',
      context_window: 1048576,
      max_tokens: 65536,
      type: 'language',
      tags: ['vision', 'reasoning', 'tool-use'],
      modalities: { input: ['text', 'image', 'file'], output: ['text'] },
      reasoning_options: [{ type: 'toggle' }],
    });
    expect(facts).toEqual({
      contextWindow: 1048576,
      maxOutput: 65536,
      vision: true,
      reasons: true,
    });
  });

  it('resolves catalogue profiles for provider/model slugs on vercel-ai-gateway', () => {
    const gemini = resolveProfile({ kind: 'vercel-ai-gateway', modelName: 'google/gemini-2.5-flash' });
    expect(gemini.vision).toBe(true);
    expect(gemini.contextWindow).toBeGreaterThanOrEqual(1_000_000);
  });
});
