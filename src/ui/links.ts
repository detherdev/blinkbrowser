// Modified for Citrus Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Links to the Citrus Browser repository and documentation. No tracking parameters.

export const websiteUrl = (path: '/' | '/docs', _place: 'side-panel' | 'settings' | 'about') =>
  path === '/docs' ? 'https://github.com/detherdev/blinkbrowser#readme' : 'https://github.com/detherdev/blinkbrowser';
