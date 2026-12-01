import { describe, expect, it } from 'vitest';
import {
  AD_SHIELD_DOMAINS,
  buildShieldSessionRules,
  classifyPopupTrap,
  isAdOrTrapUrl,
  PopupQuarantineTracker,
  registrableDomain,
} from '../index';

describe('Blink Adversarial Shield (MV3 DNR & Pop-Under Quarantine)', () => {
  it('scopes MV3 session rules strictly to active Blink agent tabs in agent_tabs mode', () => {
    expect(buildShieldSessionRules('agent_tabs', [])).toEqual([]);
    const rules = buildShieldSessionRules('agent_tabs', [42, 99, 42]);
    expect(rules.length).toBe(AD_SHIELD_DOMAINS.length);
    for (const rule of rules) {
      expect(rule.condition.tabIds).toEqual([42, 99]);
      expect(rule.action.type).toBe('block');
    }
  });

  it('omits tabIds in global mode and produces zero rules when off', () => {
    const globalRules = buildShieldSessionRules('global', []);
    expect(globalRules.length).toBe(AD_SHIELD_DOMAINS.length);
    expect(globalRules[0].condition.tabIds).toBeUndefined();
    expect(buildShieldSessionRules('off', [42])).toEqual([]);
  });

  it('detects ad/pop-under hosts and redirector query patterns', () => {
    expect(isAdOrTrapUrl('https://cdn.popads.net/pop.js')).toBe(true);
    expect(isAdOrTrapUrl('https://googleads.g.doubleclick.net/pagead/ads')).toBe(true);
    expect(isAdOrTrapUrl('https://random-stream.example/afu.php?zoneid=987')).toBe(true);
    expect(isAdOrTrapUrl('https://nba.com/games')).toBe(false);
    expect(registrableDomain('www.live.bbc.co.uk')).toBe('bbc.co.uk');
  });

  it('quarantines pop-unders and blank shells while allowing same-origin or intentional link clicks', () => {
    expect(
      classifyPopupTrap({
        sourceUrl: 'https://streams.example/game/1',
        popupUrl: 'https://popads.net/popunder?attempt=1',
      }),
    ).toMatchObject({ quarantined: true });

    expect(
      classifyPopupTrap({
        sourceUrl: 'https://streams.example/game/1',
        popupUrl: 'about:blank',
        intentionalLinkClick: false,
      }),
    ).toMatchObject({ quarantined: true });

    expect(
      classifyPopupTrap({
        sourceUrl: 'https://streams.example/game/1',
        popupUrl: 'https://shady-casino.biz/offer',
        intentionalLinkClick: false,
      }),
    ).toMatchObject({ quarantined: true });

    // Legitimate same-origin tab or explicit intentional link click is preserved.
    expect(
      classifyPopupTrap({
        sourceUrl: 'https://streams.example/game/1',
        popupUrl: 'https://player.streams.example/embed/1',
        intentionalLinkClick: false,
      }).quarantined,
    ).toBe(false);

    expect(
      classifyPopupTrap({
        sourceUrl: 'https://news.example/article',
        popupUrl: 'https://github.com/detherdev/blinkbrowser',
        intentionalLinkClick: true,
      }).quarantined,
    ).toBe(false);
  });

  it('tracks quarantined popup counts per tab cleanly', () => {
    const tracker = new PopupQuarantineTracker();
    tracker.record(7, { url: 'https://popads.net/a', domain: 'popads.net', reason: 'ad', at: 1 });
    tracker.record(7, { url: 'https://popcash.net/b', domain: 'popcash.net', reason: 'ad', at: 2 });
    expect(tracker.totalBlocked(7)).toBe(2);
    expect(tracker.totalBlocked()).toBe(2);
    tracker.clearTab(7);
    expect(tracker.totalBlocked(7)).toBe(0);
  });
});
