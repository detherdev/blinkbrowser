export { AdShieldController } from './dnr';
export type { AdShieldScope } from './dnr';
export { classifyPopupTrap, PopupQuarantineTracker } from './quarantine';
export type { PopupClassificationInput, PopupVerdict, QuarantinedPopupRecord } from './quarantine';
export {
  AD_SHIELD_DOMAINS,
  buildShieldSessionRules,
  hostOf,
  isAdOrTrapUrl,
  POPUP_TRAP_PATTERNS,
  registrableDomain,
  SHIELD_RULE_ID_BASE,
} from './rules';
