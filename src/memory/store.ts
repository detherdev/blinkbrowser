// IndexedDB persistence for OperatorMemory via src/store/db.ts.
import { db } from '@src/store/db';
import { assertNoSensitiveSecrets } from './sanitize';
import { EMPTY_OPERATOR_MEMORY } from './types';
import type { OperatorMemory, ShippingProfile, TasteRule } from './types';

function normalizeHost(domain: string): string {
  const raw = domain.trim().toLowerCase();
  try {
    if (raw.includes('://')) return new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    // Keep bare domain string.
  }
  return raw.replace(/^www\./, '').replace(/\/.*$/, '');
}

export async function getOperatorMemory(): Promise<OperatorMemory> {
  const database = await db();
  const stored = (await database.get('operator_memory', 'default')) as OperatorMemory | undefined;
  if (!stored) return structuredClone(EMPTY_OPERATOR_MEMORY);
  return {
    ...structuredClone(EMPTY_OPERATOR_MEMORY),
    ...stored,
    checkoutDefaults: {
      ...EMPTY_OPERATOR_MEMORY.checkoutDefaults,
      ...stored.checkoutDefaults,
    },
  };
}

export async function saveOperatorMemory(memory: OperatorMemory): Promise<OperatorMemory> {
  const next: OperatorMemory = { ...memory, id: 'default', updatedAt: Date.now() };
  assertNoSensitiveSecrets(next);
  const database = await db();
  await database.put('operator_memory', next);
  return next;
}

export async function addSiteQuirk(domain: string, note: string): Promise<OperatorMemory> {
  const host = normalizeHost(domain);
  const trimmed = note.trim();
  if (!host || !trimmed) throw new Error('Domain and quirk note are required.');
  const current = await getOperatorMemory();
  const list = current.siteQuirks[host] ?? [];
  const filtered = list.filter(q => q.note !== trimmed);
  filtered.push({ note: trimmed, verifiedAt: Date.now() });
  current.siteQuirks[host] = filtered.slice(-10);
  return saveOperatorMemory(current);
}

export async function addTasteRule(rule: TasteRule): Promise<OperatorMemory> {
  const current = await getOperatorMemory();
  current.tasteRules = [...current.tasteRules.filter(r => r.id !== rule.id), rule];
  return saveOperatorMemory(current);
}

export async function upsertShippingProfile(profile: ShippingProfile): Promise<OperatorMemory> {
  const current = await getOperatorMemory();
  current.checkoutDefaults.shippingProfiles = [
    ...current.checkoutDefaults.shippingProfiles.filter(p => p.alias !== profile.alias),
    profile,
  ];
  return saveOperatorMemory(current);
}

export async function clearOperatorMemory(): Promise<void> {
  const database = await db();
  await database.delete('operator_memory', 'default');
}
