// Explicit, auditable `clear_overlay` action tool (Invariant 4 & Invariant 6).
// Observation stays 100% read-only; this tool only neutralizes confirmed transparent click-hijack traps
// and logs every element neutralized in the ActionReceipt.
import { LayerError } from '../../protocol/errors';
import type { ClearOverlayArgs } from '../../protocol/schemas';
import type { ActionReceipt } from '../../protocol/results';
import type { ToolContext, ToolOutcome } from '../controller';
import { analyzePointStack } from '../perception/overlay-xray';
import type { OverlayLayerInfo } from '../perception/overlay-xray';
import { resolveTarget } from '../interaction/resolve';
import { quadArea, quadCenter, chainToTop } from '../geometry';
import type { Quad } from '../geometry';
import { withPageState } from './navigate';

export interface ClearOverlayData {
  point: { x: number; y: number };
  neutralized: string[];
  closeHint?: string;
}

export async function clearOverlay(ctx: ToolContext, args: ClearOverlayArgs): Promise<ToolOutcome> {
  const attachment = await ctx.attach();
  const { cdp, topology } = attachment;
  const tab = ctx.tab();
  const probe = tab.probe!;
  const frames = await topology.frames();
  const main = frames[0];
  if (!main) throw new LayerError('FRAME_DETACHED', 'The tab has no main frame.');

  let point = args.point;
  if (!point && args.target) {
    const resolved = await resolveTarget(ctx, args.target);
    try {
      const { quads } = await cdp.send<{ quads: Quad[] }>(resolved.frame.sessionId, 'DOM.getContentQuads', {
        backendNodeId: resolved.record.backendNodeId,
      });
      const quad = quads.find(q => quadArea(q) > 0);
      if (quad) {
        const chain = await chainToTop(cdp, resolved.frames, resolved.frame, quadCenter(quad), root =>
          probe.callGlobal(root, 'viewport'),
        );
        point = chain[chain.length - 1].point;
      }
    } finally {
      await probe.release(resolved.frame, resolved.objectId).catch(() => undefined);
    }
  }
  if (!point) {
    const vp = await probe.callGlobal<{ width: number; height: number }>(main, 'viewport');
    point = { x: Math.round(vp.width / 2), y: Math.round(vp.height / 2) };
  }

  const stack = await probe.callGlobal<OverlayLayerInfo[]>(main, 'stackAtPoint', point.x, point.y);
  const analysis = analyzePointStack(stack ?? []);

  const neutralized: string[] = [];
  if (analysis.trapLayers.length > 0) {
    tab.actionSeq++;
    const cleared = await probe.callGlobal<string[]>(main, 'neutralizeTrapsAt', point.x, point.y);
    if (Array.isArray(cleared)) neutralized.push(...cleared);
  }

  const signals: string[] = [];
  if (neutralized.length) {
    signals.push(
      `neutralized ${neutralized.length} transparent trap overlay(s): ${neutralized.slice(0, 3).join(', ')}`,
    );
  } else if (analysis.blockedBy === 'interstitial_modal') {
    signals.push(
      analysis.closeHint
        ? `interstitial modal detected; click its close control (${analysis.closeHint})`
        : 'interstitial modal detected (not a transparent trap; inspect and close safely)',
    );
  } else {
    signals.push('no transparent click-hijack overlay found at point');
  }

  const receipt: ActionReceipt = {
    action: 'clear_overlay',
    target: `point (${Math.round(point.x)}, ${Math.round(point.y)})`,
    mechanism: neutralized.length ? 'overlay_neutralized' : 'none',
    dispatched: neutralized.length > 0,
    effect: { verdict: neutralized.length ? 'changed' : 'none', signals },
  };

  return withPageState(ctx, args.observe, {
    receipt,
    data: { point, neutralized, ...(analysis.closeHint ? { closeHint: analysis.closeHint } : {}) },
    lines: [
      `clear_overlay · tab ${tab.tabId} · ${neutralized.length ? `cleared ${neutralized.length} trap(s)` : (analysis.blockedBy ?? 'clear')}`,
    ],
  });
}
