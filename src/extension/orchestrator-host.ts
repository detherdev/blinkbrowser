// Chrome MV3 implementation of TabPoolHost for Citrus's parallel WorkerPool & CandidateRacer.
// Manages collapsed Chrome Tab Groups (when tabGroups permission is granted) and syncs AdShieldController.
import type { TabPoolHost } from '@src/orchestrator';

export interface ChromeTabPoolOptions {
  /** Optional hook called whenever active worker tab IDs change so AdShieldController stays synced. */
  onWorkerTabsChanged?: (tabIds: number[]) => void | Promise<void>;
}

export class ChromeTabPoolHost implements TabPoolHost {
  #workerTabs = new Set<number>();

  constructor(private readonly options: ChromeTabPoolOptions = {}) {}

  activeWorkerTabs(): number[] {
    return [...this.#workerTabs];
  }

  async openWorkerTab(url: string, groupId?: number): Promise<{ tabId: number; groupId?: number }> {
    const tab = await chrome.tabs.create({ url, active: false });
    const tabId = tab.id;
    if (tabId === undefined) throw new Error('Chrome failed to allocate a worker tab ID.');
    this.#workerTabs.add(tabId);
    await this.options.onWorkerTabsChanged?.(this.activeWorkerTabs());

    let resolvedGroupId = groupId;
    if (typeof chrome.tabs.group === 'function') {
      try {
        resolvedGroupId =
          groupId !== undefined
            ? await chrome.tabs.group({ groupId, tabIds: [tabId] })
            : await chrome.tabs.group({ tabIds: [tabId] });
        if (resolvedGroupId !== undefined && chrome.tabGroups?.update) {
          await chrome.tabGroups.update(resolvedGroupId, {
            title: `Citrus · ${this.#workerTabs.size} running`,
            color: 'orange',
            collapsed: true,
          });
        }
      } catch {
        // Optional `tabGroups` permission may not be granted; worker tab still runs cleanly.
      }
    }
    return { tabId, groupId: resolvedGroupId };
  }

  async updateGroupTitle(groupId: number, title: string, collapsed = true): Promise<void> {
    if (!chrome.tabGroups?.update) return;
    await chrome.tabGroups.update(groupId, { title, collapsed }).catch(() => undefined);
  }

  async promoteTab(tabId: number): Promise<void> {
    // Ungroup or expand and bring the winning tab into immediate focus for the user.
    if (typeof chrome.tabs.ungroup === 'function') {
      await chrome.tabs.ungroup(tabId).catch(() => undefined);
    }
    await chrome.tabs.update(tabId, { active: true }).catch(() => undefined);
    this.#workerTabs.delete(tabId);
    await this.options.onWorkerTabsChanged?.(this.activeWorkerTabs());
  }

  async closeTab(tabId: number): Promise<void> {
    this.#workerTabs.delete(tabId);
    await chrome.tabs.remove(tabId).catch(() => undefined);
    await this.options.onWorkerTabsChanged?.(this.activeWorkerTabs());
  }
}
