import { describe, expect, it } from 'vitest';
import { fieldFactsFromSnapshot } from '../perception/capture';
import type { RawSnapshot } from '../perception/layout';
import { imageSize, jpegSize, webpSize } from '../../host/page-port';
import { NavigateArgsSchema, ScreenshotArgsSchema } from '../../protocol/schemas';
import { FAST_POST_DCL_MS, NAVIGATION_BUDGET_MS } from '../tools/navigate';
import { FAST_STABLE_GAP_MS } from '../interaction/actionability';

describe('Blink M1 Speed Baseline', () => {
  it('extracts fieldFacts directly from DOMSnapshot in-memory without CDP round-trips', () => {
    const strings = [
      '',
      'frame-1',
      'https://example.test/checkout',
      'INPUT',
      'type',
      'password',
      'autocomplete',
      'current-password',
      'name',
      'pwd',
      'id',
      'user-pwd',
      'SELECT',
    ];
    const raw: RawSnapshot = {
      strings,
      documents: [
        {
          frameId: 1,
          documentURL: 2,
          nodes: {
            nodeName: [3, 12],
            backendNodeId: [101, 202],
            attributes: [
              [4, 5, 6, 7, 8, 9, 10, 11],
              [8, 9],
            ],
          },
          layout: { nodeIndex: [], styles: [], bounds: [] },
        },
      ],
    };

    const facts = fieldFactsFromSnapshot(raw, 'frame-1', new Set([101, 202]));
    expect(facts['101']).toEqual({
      tag: 'input',
      type: 'password',
      autocomplete: 'current-password',
      name: 'pwd',
      id: 'user-pwd',
    });
    expect(facts['202']).toEqual({
      tag: 'select',
      type: undefined,
      autocomplete: undefined,
      name: 'pwd',
      id: undefined,
    });
  });

  it('parses JPEG SOF0 and WebP VP8X image dimensions cleanly', () => {
    // Minimal JPEG with SOI (FF D8) + SOF0 (FF C0) encoding 640x480
    const jpegBytes = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0xe0, 0x02, 0x80, 0x03, 0x01, 0x11, 0x00,
    ]);
    const jpegB64 = Buffer.from(jpegBytes).toString('base64');
    expect(jpegSize(jpegB64)).toEqual({ width: 640, height: 480 });
    expect(imageSize(jpegB64, 'jpeg')).toEqual({ width: 640, height: 480 });

    // Minimal WebP VP8X header encoding 1280x720 (stored as w-1=1279, h-1=719)
    const webp = new Uint8Array(30);
    webp.set(Buffer.from('RIFF'), 0);
    webp.set(Buffer.from('WEBPVP8X'), 8);
    webp[24] = 1279 & 0xff;
    webp[25] = (1279 >> 8) & 0xff;
    webp[26] = (1279 >> 16) & 0xff;
    webp[27] = 719 & 0xff;
    webp[28] = (719 >> 8) & 0xff;
    webp[29] = (719 >> 16) & 0xff;
    const webpB64 = Buffer.from(webp).toString('base64');
    expect(webpSize(webpB64)).toEqual({ width: 1280, height: 720 });
    expect(imageSize(webpB64, 'webp')).toEqual({ width: 1280, height: 720 });
  });

  it('validates tiered navigation readiness and fast screenshot options', () => {
    expect(NavigateArgsSchema.parse({ url: 'https://example.test', readiness: 'fast' }).readiness).toBe('fast');
    expect(NavigateArgsSchema.parse({ url: 'https://example.test', readiness: 'network_idle' }).readiness).toBe(
      'network_idle',
    );
    const shot = ScreenshotArgsSchema.parse({
      format: 'jpeg',
      quality: 70,
      clip: { x: 10, y: 20, width: 400, height: 300 },
    });
    expect(shot.format).toBe('jpeg');
    expect(shot.quality).toBe(70);
    expect(shot.clip?.width).toBe(400);
    expect(FAST_POST_DCL_MS).toBeLessThan(NAVIGATION_BUDGET_MS);
    expect(FAST_STABLE_GAP_MS).toBeLessThanOrEqual(25);
  });
});
