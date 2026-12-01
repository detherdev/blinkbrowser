import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { closeDb } from '@src/store/db';
import { compileTraceToSkill, getSkill, matchSkillByIntent, replaySkill, saveSkill, TraceRecorder } from '../index';
import type { ReplayLayerPort, SemanticTarget } from '../index';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('Blink M4 Procedural Skill Engine (Compile -> 0-LLM Replay -> Step-N Self-Heal)', () => {
  it('records clean traces, prunes dead-end clicks, compiles batch_fill macros, and flags consequential submits', () => {
    const recorder = new TraceRecorder('run-1', 'Checkout express shipping', 'https://shop.example/checkout');
    // Failed and no-effect clicks are automatically pruned.
    expect(
      recorder.record({
        at: 1,
        url: 'https://shop.example/checkout',
        tool: 'click',
        target: { role: 'button', accessibleName: 'Broken Ad', cssFallback: '#ad' },
        ok: false,
      }),
    ).toBe(false);
    expect(
      recorder.record({
        at: 2,
        url: 'https://shop.example/checkout',
        tool: 'click',
        target: { role: 'button', accessibleName: 'Noop', cssFallback: '#noop' },
        ok: true,
        effectVerdict: 'none',
      }),
    ).toBe(false);

    recorder.record({ at: 3, url: 'https://shop.example/checkout', tool: 'navigate', ok: true });
    recorder.record({
      at: 4,
      url: 'https://shop.example/checkout',
      tool: 'set',
      target: { role: 'textbox', accessibleName: 'Email', cssFallback: '#email' },
      value: 'alex@example.com',
      ok: true,
    });
    recorder.record({
      at: 5,
      url: 'https://shop.example/checkout',
      tool: 'set',
      target: { role: 'textbox', accessibleName: 'Postal code', cssFallback: '#postal' },
      value: '94105',
      ok: true,
    });
    recorder.record({
      at: 6,
      url: 'https://shop.example/checkout',
      tool: 'click',
      target: { role: 'button', accessibleName: 'Continue to payment', cssFallback: '#continue-payment' },
      ok: true,
      effectVerdict: 'changed',
    });
    recorder.record({
      at: 7,
      url: 'https://shop.example/checkout',
      tool: 'click',
      target: { role: 'button', accessibleName: 'Place Order ($49.00)', cssFallback: '#place-order' },
      ok: true,
      effectVerdict: 'changed',
      sensitiveCategory: 'pay',
    });

    const compiled = compileTraceToSkill(recorder.finish(), { name: 'express-checkout' });
    expect(compiled.steps.map(s => s.type)).toEqual(['navigate', 'batch_fill', 'click', 'click']);
    expect(compiled.parameters.email?.defaultValue).toBe('alex@example.com');
    expect(compiled.parameters.postal_code?.defaultValue).toBe('94105');
    // Consequential final click is deterministically tagged requiresConfirm: true.
    const finalStep = compiled.steps[3];
    expect(finalStep.type === 'click' && finalStep.requiresConfirm).toBe(true);
  });

  it('replays a 6-step skill with 0 LLM calls, enforces confirmation gates, self-heals a mutated Step N via Lane 1, and returns to 0 LLM calls on the next run', async () => {
    const skill = await saveSkill({
      id: 'skill-checkout-6',
      name: 'express-checkout',
      domain: 'shop.example',
      urlPatterns: ['https://shop.example/checkout'],
      intentTriggers: ['express checkout', 'checkout shipping'],
      parameters: {
        email: { type: 'string', required: true, defaultValue: 'alex@example.com', description: 'Email' },
        postal_code: { type: 'string', required: true, defaultValue: '94105', description: 'Postal code' },
      },
      steps: [
        { type: 'navigate', urlTemplate: 'https://shop.example/checkout' },
        { type: 'clear_overlay' },
        {
          type: 'batch_fill',
          fields: [
            { target: { role: 'textbox', accessibleName: 'Email', cssFallback: '#email' }, valueTemplate: '{{email}}' },
            {
              target: { role: 'textbox', accessibleName: 'Postal code', cssFallback: '#postal' },
              valueTemplate: '{{postal_code}}',
            },
          ],
        },
        {
          type: 'click',
          target: { role: 'button', accessibleName: 'Continue to payment', cssFallback: '#continue-payment' },
        },
        { type: 'wait_for', condition: 'selector_visible', value: '#summary' },
        {
          type: 'click',
          target: { role: 'button', accessibleName: 'Place Order ($49.00)', cssFallback: '#place-order' },
          requiresConfirm: true,
        },
      ],
      successCount: 1,
      healCount: 0,
      lastVerifiedAt: Date.now(),
      version: 1,
    });

    // Verify intent matching finds the saved skill.
    const matched = await matchSkillByIntent('Run express checkout now', 'https://shop.example/cart');
    expect(matched?.id).toBe(skill.id);

    let domMutated = false;
    const makeLayer = (): ReplayLayerPort => ({
      navigate: async () => ({ ok: true }),
      clearOverlay: async () => ({ ok: true }),
      batchFill: async fields => ({ ok: fields.length === 2 && fields[0].value === 'user@blink.dev' }),
      click: async (target: SemanticTarget) => {
        if (domMutated && target.cssFallback === '#continue-payment') {
          return { ok: false, error: 'NODE_NOT_FOUND: #continue-payment is no longer in the page' };
        }
        return { ok: true };
      },
      waitFor: async () => ({ ok: true }),
      extractJson: async () => ({ ok: true }),
      inspectMedia: async () => ({ ok: true }),
      snapshotOutline: async () => 'button [e9] "Proceed to Billing" (#proceed-billing-v2)',
    });

    // Run 1A: declining confirmation gate on Place Order halts deterministically before dispatch.
    const declined = await replaySkill({
      skill,
      params: { email: 'user@blink.dev', postal_code: '10001' },
      layer: makeLayer(),
      onConfirm: async () => false,
    });
    expect(declined.ok).toBe(false);
    expect(declined.llmCalls).toBe(0);
    expect(declined.steps[5].confirmedByUser).toBe(false);

    // Run 1B: approving confirmation completes all 6 steps in < 1.5s with 0 LLM calls.
    const fastRun = await replaySkill({
      skill,
      params: { email: 'user@blink.dev', postal_code: '10001' },
      layer: makeLayer(),
      onConfirm: async () => true,
    });
    expect(fastRun.ok).toBe(true);
    expect(fastRun.llmCalls).toBe(0);
    expect(fastRun.usedFastPath).toBe(true);
    expect(fastRun.elapsedMs).toBeLessThan(1_500);

    // Run 2: mutate Step 3's DOM selector -> Lane 1 heals ONLY Step 3, resumes 0-LLM replay, persists version 2.
    domMutated = true;
    const lane1Healer = vi.fn(async req => {
      expect(req.stepIndex).toBe(3);
      expect(req.outline).toContain('Proceed to Billing');
      return {
        healed: true,
        patchedStep: {
          type: 'click' as const,
          target: { role: 'button', accessibleName: 'Proceed to Billing', cssFallback: '#proceed-billing-v2' },
        },
      };
    });

    const healedRun = await replaySkill({
      skill: (await getSkill(skill.id))!,
      params: { email: 'user@blink.dev', postal_code: '10001' },
      layer: makeLayer(),
      onConfirm: async () => true,
      healer: lane1Healer,
    });
    expect(healedRun.ok).toBe(true);
    expect(healedRun.llmCalls).toBe(1);
    expect(healedRun.healedSteps).toEqual([3]);
    expect(lane1Healer).toHaveBeenCalledTimes(1);

    const persisted = await getSkill(skill.id);
    expect(persisted?.version).toBe(2);
    expect(persisted?.healCount).toBe(1);

    // Run 3: re-running the healed skill against the mutated DOM returns immediately to 0 LLM calls!
    lane1Healer.mockClear();
    const postHealRun = await replaySkill({
      skill: persisted!,
      params: { email: 'user@blink.dev', postal_code: '10001' },
      layer: makeLayer(),
      onConfirm: async () => true,
      healer: lane1Healer,
    });
    expect(postHealRun.ok).toBe(true);
    expect(postHealRun.llmCalls).toBe(0);
    expect(postHealRun.usedFastPath).toBe(true);
    expect(lane1Healer).not.toHaveBeenCalled();
  });
});
