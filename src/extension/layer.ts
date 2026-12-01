// The browser control layer in the worker: one controller for the product's agent sessions and the developer's test
// panel. A prompt from the layer goes to whoever holds its tab: the conversation that owns the tab (the PromptBroker),
// or else the test panel.
import { createChromeController } from '@src/browser-control';
import { classifyPopupTrap, hostOf, PopupQuarantineTracker } from '@src/shield';
import { DEFAULT_SETTINGS, settingsStorage } from '@src/store/settings';
import type {
  AskAnswer,
  AskRequest,
  ConfirmAnswer,
  ConfirmRequest,
  Controller,
  UserPrompt,
} from '@src/browser-control';

/** A handler for the prompts of tabs a product session holds. */
export interface PromptRoute {
  owns(tabId: number): boolean;
  prompt: UserPrompt;
}

const routes: PromptRoute[] = [];
let fallback: UserPrompt | null = null;

export function addPromptRoute(route: PromptRoute): void {
  routes.push(route);
}

/** The test panel's prompts, for tabs no product session holds. */
export function setFallbackPrompt(prompt: UserPrompt): void {
  fallback = prompt;
}

function pick(tabId: number): UserPrompt {
  const route = routes.find(r => r.owns(tabId));
  if (route) return route.prompt;
  if (fallback) return fallback;
  return {
    confirm: async () => 'decline',
    ask: async () => ({ outcome: 'cancel' }),
  };
}

const routedPrompt: UserPrompt = {
  confirm: (request: ConfirmRequest, signal: AbortSignal): Promise<ConfirmAnswer> =>
    pick(request.tabId).confirm(request, signal),
  ask: (request: AskRequest, signal: AbortSignal): Promise<AskAnswer> => pick(request.tabId).ask(request, signal),
};

export const popupQuarantine = new PopupQuarantineTracker();

export const controllerReady: Promise<Controller> = createChromeController({
  prompt: routedPrompt,
  quarantinePopup: async event => {
    const settings = (await settingsStorage.get().catch(() => DEFAULT_SETTINGS)) ?? DEFAULT_SETTINGS;
    if (settings.adShieldScope === 'off') return { quarantined: false };
    const verdict = classifyPopupTrap({
      sourceUrl: event.sourceUrl,
      popupUrl: event.url,
      intentionalLinkClick: event.intentionalLinkClick,
    });
    if (verdict.quarantined) {
      popupQuarantine.record(event.sourceTabId, {
        url: event.url,
        domain: hostOf(event.url),
        reason: verdict.reason ?? 'unsolicited pop-under',
        at: Date.now(),
      });
    }
    return verdict;
  },
}).then(c => {
  console.info('[layer] controller ready, epoch', c.epoch.prefix, c.epoch.persisted ? '' : '(not persisted)');
  return c;
});
