// Modified for Blink Browser (derived from Nanobrowser v0.3.0, Apache-2.0).
// Puppeteer's remaining jobs: keyboard input with its key definitions, navigation with load waits.
// Screenshots are taken with a raw Page.captureScreenshot, which leaves the viewport untouched.
import type { CdpPort, PagePort, ScreenshotOptions } from '../core/ports';
import { LayerError } from '../protocol/errors';
import { splitChord } from '../core/interaction/keys';
import { quote } from '../core/text';
import { isKnownKey } from './puppeteer';
import type { KeyInput, Page } from './puppeteer';

const MODIFIERS = new Set(['Alt', 'Control', 'Meta', 'Shift', 'ControlOrMeta']);

/** Width and height from a PNG's IHDR chunk. */
export function pngSize(base64: string): { width: number; height: number } {
  const header = atob(base64.slice(0, 44));
  const read = (offset: number) =>
    ((header.charCodeAt(offset) << 24) |
      (header.charCodeAt(offset + 1) << 16) |
      (header.charCodeAt(offset + 2) << 8) |
      header.charCodeAt(offset + 3)) >>>
    0;
  return { width: read(16), height: read(20) };
}

/** Width and height from a JPEG SOF marker (fallback 0x0 if malformed). */
export function jpegSize(base64: string): { width: number; height: number } {
  const raw = atob(base64.slice(0, 8192));
  let i = 2;
  while (i + 8 < raw.length) {
    if (raw.charCodeAt(i) !== 0xff) break;
    const marker = raw.charCodeAt(i + 1);
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (raw.charCodeAt(i + 5) << 8) | raw.charCodeAt(i + 6);
      const width = (raw.charCodeAt(i + 7) << 8) | raw.charCodeAt(i + 8);
      return { width, height };
    }
    const len = (raw.charCodeAt(i + 2) << 8) | raw.charCodeAt(i + 3);
    if (len < 2) break;
    i += 2 + len;
  }
  return { width: 0, height: 0 };
}

/** Width and height from a WebP VP8/VP8L/VP8X header. */
export function webpSize(base64: string): { width: number; height: number } {
  const raw = atob(base64.slice(0, 64));
  if (raw.length < 30) return { width: 0, height: 0 };
  const chunk = raw.slice(12, 16);
  if (chunk === 'VP8X') {
    const w = 1 + (raw.charCodeAt(24) | (raw.charCodeAt(25) << 8) | (raw.charCodeAt(26) << 16));
    const h = 1 + (raw.charCodeAt(27) | (raw.charCodeAt(28) << 8) | (raw.charCodeAt(29) << 16));
    return { width: w, height: h };
  }
  if (chunk === 'VP8 ') {
    const w = (raw.charCodeAt(26) | (raw.charCodeAt(27) << 8)) & 0x3fff;
    const h = (raw.charCodeAt(28) | (raw.charCodeAt(29) << 8)) & 0x3fff;
    return { width: w, height: h };
  }
  if (chunk === 'VP8L') {
    const b0 = raw.charCodeAt(21);
    const b1 = raw.charCodeAt(22);
    const b2 = raw.charCodeAt(23);
    const b3 = raw.charCodeAt(24);
    const w = 1 + (((b1 & 0x3f) << 8) | b0);
    const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    return { width: w, height: h };
  }
  return { width: 0, height: 0 };
}

export function imageSize(base64: string, format: 'png' | 'jpeg' | 'webp'): { width: number; height: number } {
  if (format === 'jpeg') return jpegSize(base64);
  if (format === 'webp') return webpSize(base64);
  return pngSize(base64);
}

export class PuppeteerPagePort implements PagePort {
  constructor(
    private readonly page: Page,
    private readonly cdp: CdpPort,
  ) {}

  async screenshot(options: ScreenshotOptions) {
    const format = options.format ?? 'png';
    const params: Record<string, unknown> = {
      format,
      ...(format !== 'png' ? { quality: options.quality ?? 72 } : {}),
    };
    if (options.clip) {
      params.clip = { ...options.clip, scale: 1 };
      params.captureBeyondViewport = true;
    } else if (options.fullPage) {
      const metrics = await this.cdp.send<{ cssContentSize: { width: number; height: number } }>(
        undefined,
        'Page.getLayoutMetrics',
      );
      params.clip = {
        x: 0,
        y: 0,
        width: metrics.cssContentSize.width,
        height: metrics.cssContentSize.height,
        scale: 1,
      };
      params.captureBeyondViewport = true;
    }
    const { data } = await this.cdp.send<{ data: string }>(undefined, 'Page.captureScreenshot', params, 20_000);
    return {
      base64: data,
      mimeType: `image/${format}` as 'image/png' | 'image/jpeg' | 'image/webp',
      ...imageSize(data, format),
    };
  }

  /** A chord such as "Control+A": the same split as the gate's (core/interaction/keys.ts), modifiers mapped. */
  chord(keys: string): { modifiers: string[]; key: string } {
    const { modifiers: parts, key } = splitChord(keys);
    const isMac = /Mac/i.test(navigator.userAgent);
    const modifiers = parts.map(m => (m === 'ControlOrMeta' ? (isMac ? 'Meta' : 'Control') : m));
    for (const modifier of modifiers) {
      if (!MODIFIERS.has(modifier)) throw new LayerError('INVALID_ARGUMENT', `Unknown modifier "${modifier}"`);
    }
    if (!isKnownKey(key)) throw new LayerError('INVALID_ARGUMENT', `Unknown key ${quote(key, 40)}`);
    return { modifiers, key };
  }

  async keyDown(key: string): Promise<void> {
    await this.page.keyboard.down(key as KeyInput);
  }

  async keyUp(key: string): Promise<void> {
    await this.page.keyboard.up(key as KeyInput);
  }

  isKey(char: string): boolean {
    return isKnownKey(char);
  }

  async insertCharacter(char: string): Promise<void> {
    await this.page.keyboard.sendCharacter(char);
  }

  async goto(url: string, timeoutMs: number): Promise<void> {
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
  }

  async goBack(timeoutMs: number): Promise<void> {
    await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
  }

  async goForward(timeoutMs: number): Promise<void> {
    await this.page.goForward({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
  }

  async reload(timeoutMs: number): Promise<void> {
    await this.page.reload({ waitUntil: 'domcontentloaded', timeout: timeoutMs });
  }
}
