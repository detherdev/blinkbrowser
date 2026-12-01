// Deterministic non-PCI & non-secret validation guard enforced before persisting OperatorMemory.
import type { OperatorMemory } from './types';

/** Luhn checksum check to identify real 13-19 digit payment card PANs. */
export function isLuhnCardNumber(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const CARD_CANDIDATE_RE = /(?:\d[\s-]?){13,19}/g;
const SECRET_PATTERN_RE = /\b(cvv|cvc|security\s*code|pin\s*code|password|passwd)\s*[:=]\s*\S+/i;

/** Scans a text string for raw payment card PANs or credential assignments. */
export function detectSensitiveSecret(text: string): string | null {
  if (SECRET_PATTERN_RE.test(text)) {
    return 'OperatorMemory cannot store passwords, PINs, or CVV/CVC security codes.';
  }
  const matches = text.match(CARD_CANDIDATE_RE) ?? [];
  for (const m of matches) {
    const digits = m.replace(/\D/g, '');
    if (isLuhnCardNumber(digits)) {
      return 'OperatorMemory cannot store raw payment card numbers (PCI boundary).';
    }
  }
  return null;
}

/** Recursively validates an OperatorMemory payload and throws if any PCI/credential data is detected. */
export function assertNoSensitiveSecrets(memory: OperatorMemory): void {
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      const problem = detectSensitiveSecret(value);
      if (problem) throw new Error(problem);
      return;
    }
    if (Array.isArray(value)) {
      for (const item of value) walk(item);
      return;
    }
    if (value && typeof value === 'object') {
      for (const v of Object.values(value)) walk(v);
    }
  };
  walk(memory);
}
