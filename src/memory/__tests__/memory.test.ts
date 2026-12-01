import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { closeDb } from '@src/store/db';
import {
  addSiteQuirk,
  addTasteRule,
  EMPTY_OPERATOR_MEMORY,
  formatMemoryBlock,
  getOperatorMemory,
  saveOperatorMemory,
  selectRelevantMemory,
  upsertShippingProfile,
} from '../index';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe('Blink M4 OperatorMemory (Non-PCI & Domain-Scoped Injection)', () => {
  it('persists non-PCI defaults, taste rules, and host quirks in IndexedDB', async () => {
    await upsertShippingProfile({
      alias: 'Home',
      fullName: 'Alex Rivera',
      addressLines: ['123 Market St'],
      city: 'San Francisco',
      region: 'CA',
      postalCode: '94105',
      country: 'US',
      phone: '555-0100',
    });
    await addTasteRule({
      id: 'flights-direct',
      category: 'travel',
      rule: 'Prefer direct flights with carry-on included',
      priority: 'hard',
    });
    await addTasteRule({
      id: 'media-hd',
      category: 'media',
      rule: 'Prefer 1080p streams and avoid Mirror 1 if it buffers',
      priority: 'soft',
    });
    await addSiteQuirk('https://shop.example/checkout', 'Promo input is inside "Have a gift card?" accordion');
    await addSiteQuirk('https://other.example/', 'Unrelated site quirk that must not leak');

    const loaded = await getOperatorMemory();
    expect(loaded.checkoutDefaults.shippingProfiles).toHaveLength(1);
    expect(loaded.tasteRules).toHaveLength(2);
    expect(loaded.siteQuirks['shop.example']).toHaveLength(1);

    // Domain-scoped slice for shop.example checkout includes ONLY shop.example quirks + shipping defaults, NOT other.example or travel rules.
    const checkoutSlice = selectRelevantMemory(loaded, {
      domain: 'https://www.shop.example/cart/checkout',
      intent: 'Complete checkout and ship to Home',
    });
    expect(checkoutSlice.siteQuirks.map(q => q.note)).toEqual(['Promo input is inside "Have a gift card?" accordion']);
    expect(checkoutSlice.checkoutDefaults?.shippingProfiles[0].alias).toBe('Home');
    expect(checkoutSlice.tasteRules.some(r => r.id === 'flights-direct')).toBe(false);

    const formatted = formatMemoryBlock(checkoutSlice);
    expect(formatted).toContain('shop.example');
    expect(formatted).toContain('Alex Rivera');
    expect(formatted).not.toContain('other.example');
    expect(formatted).not.toContain('direct flights');

    // Non-checkout media intent does NOT inject shipping addresses.
    const mediaSlice = selectRelevantMemory(loaded, {
      domain: 'https://streams.example/nba',
      intent: 'Watch live NBA game stream',
    });
    expect(mediaSlice.checkoutDefaults).toBeUndefined();
    expect(mediaSlice.tasteRules.map(r => r.id)).toContain('media-hd');
  });

  it('rejects raw payment card numbers (Luhn-valid PAN) and credential strings at the store boundary', async () => {
    const withCard = structuredClone(EMPTY_OPERATOR_MEMORY);
    withCard.tasteRules.push({
      id: 'bad',
      category: 'shopping',
      rule: 'Use card 4111 1111 1111 1111',
      priority: 'hard',
    });
    await expect(saveOperatorMemory(withCard)).rejects.toThrow(/PCI/i);

    await expect(addSiteQuirk('bank.example', 'password: supersecret123')).rejects.toThrow(/passwords/i);
  });
});
