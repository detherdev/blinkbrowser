// Deterministic overlay & transparent click-hijack classifier.
// Pure read-only analysis over DOM hit-test stacks returned by the in-page probe.

export type OverlayKind = 'transparent_click_trap' | 'interstitial_modal' | 'transient_blocker' | 'content';

export interface OverlayLayerInfo {
  tag: string;
  id: string;
  className: string;
  role: string;
  opacity: number;
  bgTransparent: boolean;
  position: string;
  zIndex: number;
  width: number;
  height: number;
  /** Fraction of viewport area covered by this element (0..1). */
  viewportCoverage: number;
  hasVisibleText: boolean;
  hasMediaChild: boolean;
  pointerEvents: string;
  description: string;
  /** Selector or text hint for a visible close control inside an interstitial modal, if found. */
  closeHint?: string;
}

export interface OverlayClassification {
  kind: OverlayKind;
  confidence: number;
  reason: string;
}

export interface StackAnalysis {
  blockedBy: Exclude<OverlayKind, 'content'> | null;
  topLayer?: OverlayLayerInfo;
  trapLayers: OverlayLayerInfo[];
  closeHint?: string;
  confidence: number;
  reason: string;
}

const MODAL_TAG_OR_ROLE = /^(dialog|alertdialog)$/i;
const OVERLAY_NAME_HINT = /(overlay|backdrop|scrim|interstitial|popunder|popup|ad[-_]?cover|click[-_]?trap|modal)/i;

/** Classifies a single DOM element from an `elementsFromPoint` hit-test stack. */
export function classifyOverlayLayer(layer: OverlayLayerInfo): OverlayClassification {
  if (layer.pointerEvents === 'none') {
    return { kind: 'content', confidence: 0, reason: 'does not intercept pointer events' };
  }

  const tag = layer.tag.toLowerCase();
  const positioned = layer.position === 'fixed' || layer.position === 'absolute' || layer.position === 'sticky';
  const highZ = layer.zIndex >= 50;
  const veryHighZ = layer.zIndex >= 1_000;
  const largeCover = layer.viewportCoverage >= 0.3;
  const mediumCover = layer.viewportCoverage >= 0.12;
  const nameLooksLikeOverlay = OVERLAY_NAME_HINT.test(`${layer.id} ${layer.className}`);

  // 1. Transparent click-hijack trap: invisible or empty transparent sheet intercepting pointer events over content.
  const visuallyInvisible =
    layer.opacity <= 0.08 || (layer.bgTransparent && !layer.hasVisibleText && !layer.hasMediaChild);
  if (
    visuallyInvisible &&
    positioned &&
    !layer.hasMediaChild &&
    tag !== 'video' &&
    tag !== 'canvas' &&
    (largeCover || (mediumCover && (veryHighZ || nameLooksLikeOverlay)) || (highZ && tag === 'a'))
  ) {
    const confidence =
      layer.opacity <= 0.08 && veryHighZ ? 0.98 : layer.opacity <= 0.08 || (largeCover && veryHighZ) ? 0.92 : 0.82;
    return {
      kind: 'transparent_click_trap',
      confidence,
      reason: `transparent ${layer.position} ${tag} (opacity=${layer.opacity.toFixed(2)}, z=${layer.zIndex}, cov=${Math.round(layer.viewportCoverage * 100)}%)`,
    };
  }

  // 2. Interstitial modal / ad lightbox: positioned high-z layer or dialog covering significant area or offering close.
  if (
    (MODAL_TAG_OR_ROLE.test(layer.role) || tag === 'dialog' || (positioned && highZ)) &&
    (largeCover || Boolean(layer.closeHint) || (mediumCover && nameLooksLikeOverlay))
  ) {
    return {
      kind: 'interstitial_modal',
      confidence: layer.closeHint ? 0.9 : 0.78,
      reason: `positioned modal/interstitial ${tag} (z=${layer.zIndex}, cov=${Math.round(layer.viewportCoverage * 100)}%)`,
    };
  }

  // 3. Transient blocker: small floating toast/banner/tooltip.
  if (positioned && highZ && !largeCover) {
    return {
      kind: 'transient_blocker',
      confidence: 0.65,
      reason: `floating ${layer.position} ${tag} (z=${layer.zIndex})`,
    };
  }

  return { kind: 'content', confidence: 0, reason: 'normal page element' };
}

/** Analyzes an ordered top-to-bottom hit-test stack at a target point. */
export function analyzePointStack(layers: readonly OverlayLayerInfo[]): StackAnalysis {
  if (!layers.length) {
    return { blockedBy: null, trapLayers: [], confidence: 0, reason: 'empty stack' };
  }
  const trapLayers: OverlayLayerInfo[] = [];
  let topBlocked: {
    kind: Exclude<OverlayKind, 'content'>;
    layer: OverlayLayerInfo;
    confidence: number;
    reason: string;
  } | null = null;

  for (const layer of layers) {
    const verdict = classifyOverlayLayer(layer);
    if (verdict.kind === 'transparent_click_trap') {
      trapLayers.push(layer);
    }
    if (!topBlocked && verdict.kind !== 'content') {
      topBlocked = { kind: verdict.kind, layer, confidence: verdict.confidence, reason: verdict.reason };
    }
  }

  if (!topBlocked) {
    return {
      blockedBy: null,
      topLayer: layers[0],
      trapLayers,
      confidence: 0,
      reason: 'top element is normal content',
    };
  }

  return {
    blockedBy: topBlocked.kind,
    topLayer: topBlocked.layer,
    trapLayers,
    closeHint: topBlocked.layer.closeHint,
    confidence: topBlocked.confidence,
    reason: topBlocked.reason,
  };
}
