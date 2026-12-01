// Domain- and task-scoped memory slicer: injects only relevant quirks, taste rules, and non-PCI defaults.
// Never dumps the full OperatorMemory store into prompts.
import type { CheckoutDefaults, OperatorMemory, SiteQuirk, TasteCategory, TasteRule } from './types';

export interface MemoryQuery {
  /** Active tab URL or hostname (used to match per-host siteQuirks). */
  domain?: string;
  /** User task prompt (used to choose relevant taste categories & whether checkout defaults are needed). */
  intent?: string;
}

export interface MemorySlice {
  domain: string;
  siteQuirks: SiteQuirk[];
  tasteRules: TasteRule[];
  checkoutDefaults?: CheckoutDefaults;
}

const CHECKOUT_INTENT_RE =
  /\b(checkout|check out|buy|purchase|order|ship|shipping|cart|book|booking|reserve|address|delivery)\b/i;

function inferCategories(intent: string): Set<TasteCategory> {
  const cats = new Set<TasteCategory>(['general']);
  if (/\b(buy|shop|price|store|cart|checkout|order|deal|product|amazon|shipping)\b/i.test(intent)) cats.add('shopping');
  if (/\b(flight|hotel|airbnb|travel|trip|airline|booking|train)\b/i.test(intent)) cats.add('travel');
  if (/\b(food|restaurant|dinner|delivery|doordash|ubereats|menu|eat)\b/i.test(intent)) cats.add('food');
  if (/\b(stream|video|watch|nba|nfl|game|match|movie|youtube|twitch|live)\b/i.test(intent)) cats.add('media');
  if (/\b(research|compare|find|paper|article|docs|news)\b/i.test(intent)) cats.add('research');
  return cats;
}

function normalizeHost(input?: string): string {
  if (!input) return '';
  const raw = input.trim().toLowerCase();
  try {
    if (raw.includes('://')) return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // Keep bare host.
  }
  return raw.replace(/^www\./, '').replace(/\/.*$/, '');
}

/** Selects only domain-matching quirks, task-matching taste rules, and checkout defaults when relevant. */
export function selectRelevantMemory(memory: OperatorMemory, query: MemoryQuery): MemorySlice {
  const host = normalizeHost(query.domain);
  const intent = query.intent ?? '';
  const categories = inferCategories(intent);

  const siteQuirks: SiteQuirk[] = [];
  if (host) {
    for (const [key, quirks] of Object.entries(memory.siteQuirks)) {
      const k = normalizeHost(key);
      if (k && (host === k || host.endsWith(`.${k}`))) {
        siteQuirks.push(...quirks);
      }
    }
  }

  const tasteRules = memory.tasteRules
    .filter(r => categories.has(r.category))
    .sort((a, b) => (a.priority === 'hard' ? 0 : 1) - (b.priority === 'hard' ? 0 : 1))
    .slice(0, 8);

  const includeCheckout =
    CHECKOUT_INTENT_RE.test(intent) &&
    (memory.checkoutDefaults.shippingProfiles.length > 0 || Boolean(memory.checkoutDefaults.email));

  return {
    domain: host,
    siteQuirks: siteQuirks.slice(-6),
    tasteRules,
    ...(includeCheckout ? { checkoutDefaults: memory.checkoutDefaults } : {}),
  };
}

/** Formats a compact, bounded (< 1,500 chars) memory block for system prompt injection, or empty string when unused. */
export function formatMemoryBlock(slice: MemorySlice): string {
  const lines: string[] = [];
  if (slice.siteQuirks.length) {
    lines.push(`Site quirks for ${slice.domain}:`);
    for (const q of slice.siteQuirks) lines.push(`- ${q.note}`);
  }
  if (slice.tasteRules.length) {
    lines.push('Operator preferences:');
    for (const r of slice.tasteRules) lines.push(`- [${r.priority}] ${r.rule}`);
  }
  if (slice.checkoutDefaults) {
    const c = slice.checkoutDefaults;
    lines.push(
      `Checkout defaults (non-PCI): delivery=${c.preferredDeliverySpeed}${c.email ? `, email=${c.email}` : ''}`,
    );
    for (const p of c.shippingProfiles.slice(0, 2)) {
      lines.push(
        `- Shipping "${p.alias}": ${p.fullName}, ${p.addressLines.join(' ')}, ${p.city}, ${p.region} ${p.postalCode}, ${p.country} (${p.phone})`,
      );
    }
  }
  if (!lines.length) return '';
  return lines.join('\n').slice(0, 1_500);
}
