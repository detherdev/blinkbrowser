// Layer-0 Pop-Under & Tab-Hijack Quarantine.
// Deterministically classifies unsolicited tabs spawned during page clicks so Blink kills them in < 20ms
// instead of adopting spam tabs into the agent session.
import { hostOf, isAdOrTrapUrl, registrableDomain } from './rules';

export interface PopupClassificationInput {
  sourceUrl: string;
  popupUrl: string;
  /** True when the action that preceded the popup was explicitly clicking an anchor link with a matching href. */
  intentionalLinkClick?: boolean;
}

export interface PopupVerdict {
  quarantined: boolean;
  reason?: string;
}

export interface QuarantinedPopupRecord {
  url: string;
  domain: string;
  reason: string;
  at: number;
}

/**
 * Classifies whether a page-opened tab (`window.open` / `target=_blank`) is an unsolicited pop-under or ad redirector.
 */
export function classifyPopupTrap(input: PopupClassificationInput): PopupVerdict {
  const popupUrl = input.popupUrl.trim();
  const sourceUrl = input.sourceUrl.trim();

  if (isAdOrTrapUrl(popupUrl)) {
    return { quarantined: true, reason: 'known ad or pop-under redirector' };
  }

  if (!popupUrl || popupUrl === 'about:blank' || popupUrl.startsWith('javascript:')) {
    if (!input.intentionalLinkClick) {
      return { quarantined: true, reason: 'unsolicited blank pop-under shell' };
    }
    return { quarantined: false };
  }

  // Never quarantine browser-internal or localhost test pages unless explicitly matched as a trap fixture path.
  const popupHost = hostOf(popupUrl);
  const sourceHost = hostOf(sourceUrl);
  if (!popupHost || !sourceHost) return { quarantined: false };

  const sameSite = registrableDomain(popupHost) === registrableDomain(sourceHost);
  if (sameSite) return { quarantined: false };

  // Cross-origin tab spawned during a non-link interaction (e.g., clicking a video container, play button, or div).
  if (!input.intentionalLinkClick) {
    return { quarantined: true, reason: `unsolicited cross-origin pop-under to ${popupHost}` };
  }

  return { quarantined: false };
}

export class PopupQuarantineTracker {
  #counts = new Map<number, QuarantinedPopupRecord[]>();

  record(sourceTabId: number, entry: QuarantinedPopupRecord): void {
    const list = this.#counts.get(sourceTabId) ?? [];
    list.push(entry);
    if (list.length > 50) list.shift();
    this.#counts.set(sourceTabId, list);
  }

  list(sourceTabId: number): QuarantinedPopupRecord[] {
    return [...(this.#counts.get(sourceTabId) ?? [])];
  }

  totalBlocked(sourceTabId?: number): number {
    if (sourceTabId !== undefined) return this.#counts.get(sourceTabId)?.length ?? 0;
    let total = 0;
    for (const list of this.#counts.values()) total += list.length;
    return total;
  }

  clearTab(sourceTabId: number): void {
    this.#counts.delete(sourceTabId);
  }
}
