// Modified for Blink Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Blink does not open external uninstall surveys.

export const UNINSTALL_FORM = '';

/** No-op: Blink sends no uninstall telemetry or survey redirects. */
export function setUninstallPage(): void {
  // Intentionally empty.
}
