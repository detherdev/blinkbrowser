// MV3 declarativeNetRequest session rule manager for Blink Ad Shield.
// Default scope: agent tabs only — zero impact on the user's normal browsing tabs.
import { buildShieldSessionRules, SHIELD_RULE_ID_BASE } from './rules';

export type AdShieldScope = 'agent_tabs' | 'global' | 'off';

export class AdShieldController {
  #activeRuleIds: number[] = [];
  #chain: Promise<void> = Promise.resolve();

  /** Synchronizes Chrome MV3 session rules to the current scope and active agent tab IDs. */
  sync(scope: AdShieldScope, agentTabIds: readonly number[]): Promise<void> {
    const next = this.#chain.then(() => this.#apply(scope, agentTabIds));
    this.#chain = next.catch(() => undefined);
    return next;
  }

  /** Clears all Blink session rules on shutdown or disable. */
  clear(): Promise<void> {
    return this.sync('off', []);
  }

  async #apply(scope: AdShieldScope, agentTabIds: readonly number[]): Promise<void> {
    if (typeof chrome === 'undefined' || !chrome.declarativeNetRequest?.updateSessionRules) return;
    const addRules = buildShieldSessionRules(scope, agentTabIds);
    // Discover any previously installed Blink rules so worker restarts never leak stale rule IDs.
    let existingIds = this.#activeRuleIds;
    try {
      const existing = await chrome.declarativeNetRequest.getSessionRules();
      existingIds = existing.map(r => r.id).filter(id => id >= SHIELD_RULE_ID_BASE && id < SHIELD_RULE_ID_BASE + 5_000);
    } catch {
      // Fall back to locally tracked IDs.
    }
    const removeRuleIds = [...new Set([...existingIds, ...addRules.map(r => r.id)])];
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });
    this.#activeRuleIds = addRules.map(r => r.id);
  }
}
