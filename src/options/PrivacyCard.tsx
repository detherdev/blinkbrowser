// Modified for Citrus Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Settings → Data → Privacy: Citrus Browser ships with zero telemetry.
import { t } from '@src/ui/i18n';
import { SettingsCard } from './SettingsCard';

export const PRIVACY_URL = 'https://github.com/detherdev/blinkbrowser/blob/HEAD/PRIVACY.md';

export function PrivacyCard() {
  return (
    <SettingsCard title={t('privacy.title')} className="flex flex-col gap-3">
      <p className="text-sm font-medium">{t('privacy.zeroTelemetry')}</p>
      <p className="text-sm text-nb-muted">{t('privacy.zeroTelemetryHint')}</p>
      <a className="self-start text-sm text-nb-accent underline" href={PRIVACY_URL} target="_blank" rel="noreferrer">
        {t('privacy.policy')}
      </a>
    </SettingsCard>
  );
}
