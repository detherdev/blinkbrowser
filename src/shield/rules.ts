// Blink Adversarial Shield: curated ad/pop-under/click-hijack domain list and MV3 declarativeNetRequest rule builder.
// Pure deterministic logic — zero network fetches, zero external dependencies.

export const SHIELD_RULE_ID_BASE = 90_000;

/**
 * High-impact ad networks, pop-under script hosts, and click-hijack redirectors.
 * Scoped by default to Blink agent tabs only via MV3 session rules.
 */
export const AD_SHIELD_DOMAINS: readonly string[] = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'imasdk.googleapis.com',
  'adnxs.com',
  'adsrvr.org',
  'amazon-adsystem.com',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'criteo.com',
  'criteo.net',
  'casalemedia.com',
  'taboola.com',
  'outbrain.com',
  'mgid.com',
  'revcontent.com',
  'popads.net',
  'popcash.net',
  'propellerads.com',
  'propellerclick.com',
  'monetag.com',
  'alwingulla.com',
  'exoclick.com',
  'exosrv.com',
  'realsrv.com',
  'juicyads.com',
  'trafficjunky.com',
  'trafficjunky.net',
  'trafficstars.com',
  'clickadu.com',
  'clickaine.com',
  'hilltopads.net',
  'hilltopads.com',
  'adsterra.com',
  'highperformanceformat.com',
  'effectivegatecpm.com',
  'profitablegatecpm.com',
  'ad-maven.com',
  'admaven.com',
  'onclickalgo.com',
  'onclickmax.com',
  'onclicksuper.com',
  'onclkds.com',
  'acscdn.com',
  'richpush.co',
  'pushnami.com',
  'pushwelcome.com',
  'galaksion.com',
  'bidvertiser.com',
  'infolinks.com',
  'adcash.com',
  'ufpcdn.com',
  'dtscout.com',
  'histats.com',
  'whos.amung.us',
  'statcounter.com',
  'scorecardresearch.com',
  'quantserve.com',
  'hotjar.com',
  'fullstory.com',
  'clarity.ms',
  'mc.yandex.ru',
  'bet365.com',
  '1xbet.com',
];

/** URL path/query patterns strongly associated with pop-under and click-hijack redirectors. */
export const POPUP_TRAP_PATTERNS: readonly RegExp[] = [
  /\/(popunder|pop-under|pop\.php|pop\.js|afu\.php|click\.php|out\.php|go\.php|redirect\.php|adclick)\b/i,
  /[?&](utm_medium=pop|popunder=1|clickid=|zoneid=|aff_id=|subid=)/i,
  /\/(ads|adserver|adsystem|vast|vmap|preroll)\//i,
];

const BLOCKED_RESOURCE_TYPES: chrome.declarativeNetRequest.ResourceType[] = [
  'script' as chrome.declarativeNetRequest.ResourceType,
  'sub_frame' as chrome.declarativeNetRequest.ResourceType,
  'xmlhttprequest' as chrome.declarativeNetRequest.ResourceType,
  'image' as chrome.declarativeNetRequest.ResourceType,
  'media' as chrome.declarativeNetRequest.ResourceType,
  'ping' as chrome.declarativeNetRequest.ResourceType,
  'other' as chrome.declarativeNetRequest.ResourceType,
];

/** Extracts a lowercased hostname without leading www. from any URL string. */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Rough eTLD+1 site key (last two labels, handling common two-part ccTLDs like .co.uk). */
export function registrableDomain(host: string): string {
  const clean = host
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  if (!clean) return '';
  const parts = clean.split('.');
  if (parts.length <= 2) return clean;
  const lastTwo = parts.slice(-2).join('.');
  if (/^(co|com|org|net|gov|edu|ac)\.[a-z]{2}$/.test(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

/** Returns true when a URL belongs to a known ad/pop-under host or redirector pattern. */
export function isAdOrTrapUrl(url: string): boolean {
  const host = hostOf(url);
  if (host) {
    for (const domain of AD_SHIELD_DOMAINS) {
      if (host === domain || host.endsWith(`.${domain}`)) return true;
    }
  }
  return POPUP_TRAP_PATTERNS.some(re => re.test(url));
}

/**
 * Compiles MV3 declarativeNetRequest session rules.
 * - When `scope` is `'agent_tabs'`, rules apply ONLY to `tabIds` (returns empty if no agent tabs are active).
 * - When `scope` is `'global'`, rules apply across all tabs.
 * - When `scope` is `'off'`, returns an empty rule list.
 */
export function buildShieldSessionRules(
  scope: 'agent_tabs' | 'global' | 'off',
  tabIds: readonly number[],
): chrome.declarativeNetRequest.Rule[] {
  if (scope === 'off') return [];
  const uniqueTabs = [...new Set(tabIds.filter(id => Number.isInteger(id) && id > 0))];
  if (scope === 'agent_tabs' && uniqueTabs.length === 0) return [];

  return AD_SHIELD_DOMAINS.map((domain, index) => ({
    id: SHIELD_RULE_ID_BASE + index,
    priority: 1,
    action: { type: 'block' as chrome.declarativeNetRequest.RuleActionType },
    condition: {
      urlFilter: `||${domain}^`,
      resourceTypes: BLOCKED_RESOURCE_TYPES,
      ...(scope === 'agent_tabs' ? { tabIds: uniqueTabs } : {}),
    },
  }));
}
