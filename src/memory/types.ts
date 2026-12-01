// Typed, domain-scoped OperatorMemory contracts.
// Strictly non-PCI: raw card numbers, CVVs, and passwords are rejected at the store boundary.

export interface ShippingProfile {
  alias: string;
  fullName: string;
  addressLines: string[];
  city: string;
  region: string;
  postalCode: string;
  country: string;
  phone: string;
}

export interface CheckoutDefaults {
  shippingProfiles: ShippingProfile[];
  email: string;
  preferredDeliverySpeed: 'cheapest' | 'fastest' | 'balanced';
  loyaltyIds: Record<string, string>;
}

export type TasteCategory = 'shopping' | 'travel' | 'food' | 'research' | 'media' | 'general';

export interface TasteRule {
  id: string;
  category: TasteCategory;
  rule: string;
  priority: 'hard' | 'soft';
}

export interface SiteQuirk {
  note: string;
  verifiedAt: number;
}

export interface OperatorMemory {
  id: 'default';
  checkoutDefaults: CheckoutDefaults;
  tasteRules: TasteRule[];
  siteQuirks: Record<string, SiteQuirk[]>;
  updatedAt: number;
}

export const EMPTY_OPERATOR_MEMORY: OperatorMemory = {
  id: 'default',
  checkoutDefaults: {
    shippingProfiles: [],
    email: '',
    preferredDeliverySpeed: 'balanced',
    loyaltyIds: {},
  },
  tasteRules: [],
  siteQuirks: {},
  updatedAt: 0,
};
