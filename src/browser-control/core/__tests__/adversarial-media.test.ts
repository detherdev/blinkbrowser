import { describe, expect, it, vi } from 'vitest';
import { analyzePointStack, classifyOverlayLayer } from '../perception/overlay-xray';
import type { OverlayLayerInfo } from '../perception/overlay-xray';
import { classifyMediaResponse, isSensitiveTapUrl, NetworkTap } from '../perception/network-tap';
import { bestMediaVerdict, scoreMediaCandidate } from '../perception/media-probe';
import type { RawVideoSnapshot } from '../perception/media-probe';
import { shouldCaptureAdFrame } from '../perception/capture';
import type { CdpPort } from '../ports';

function makeLayer(overrides: Partial<OverlayLayerInfo>): OverlayLayerInfo {
  return {
    tag: 'div',
    id: '',
    className: '',
    role: '',
    opacity: 1,
    bgTransparent: false,
    position: 'static',
    zIndex: 0,
    width: 400,
    height: 300,
    viewportCoverage: 0.1,
    hasVisibleText: true,
    hasMediaChild: false,
    pointerEvents: 'auto',
    description: 'div',
    ...overrides,
  };
}

function makeVideo(overrides: Partial<RawVideoSnapshot>): RawVideoSnapshot {
  return {
    index: 0,
    rect: { x: 0, y: 0, width: 640, height: 360 },
    readyState: 4,
    paused: false,
    muted: false,
    ended: false,
    currentTime: 10,
    duration: null,
    videoWidth: 1280,
    videoHeight: 720,
    totalVideoFrames: 100,
    droppedVideoFrames: 0,
    adSignals: [],
    src: 'blob:https://player.example/live',
    ...overrides,
  };
}

describe('Blink M2 Adversarial X-Ray, Network Tap & Media Probe', () => {
  it('classifies transparent full-viewport click-hijack traps vs interstitial modals vs content', () => {
    const trap = makeLayer({
      tag: 'div',
      id: 'trap-1',
      opacity: 0.01,
      bgTransparent: true,
      position: 'fixed',
      zIndex: 2147483647,
      viewportCoverage: 0.99,
      hasVisibleText: false,
      description: 'div#trap-1',
    });
    expect(classifyOverlayLayer(trap).kind).toBe('transparent_click_trap');

    const modal = makeLayer({
      tag: 'div',
      role: 'dialog',
      position: 'fixed',
      zIndex: 500,
      viewportCoverage: 0.5,
      hasVisibleText: true,
      closeHint: 'button.close "×"',
    });
    expect(classifyOverlayLayer(modal).kind).toBe('interstitial_modal');

    const video = makeLayer({
      tag: 'video',
      position: 'relative',
      viewportCoverage: 0.4,
      hasMediaChild: true,
      hasVisibleText: false,
    });
    expect(classifyOverlayLayer(video).kind).toBe('content');

    const stack = analyzePointStack([trap, modal, video]);
    expect(stack.blockedBy).toBe('transparent_click_trap');
    expect(stack.trapLayers).toHaveLength(1);
    expect(stack.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('captures HLS/DASH/JSON traffic in NetworkTap while excluding sensitive payment/auth URLs', () => {
    expect(isSensitiveTapUrl('https://js.stripe.com/v3/tokens')).toBe(true);
    expect(isSensitiveTapUrl('https://shop.example/checkout/payment')).toBe(true);
    expect(isSensitiveTapUrl('https://cdn.stream.example/live/master.m3u8')).toBe(false);

    expect(classifyMediaResponse('https://cdn.example/live/index.m3u8', 'application/vnd.apple.mpegurl')).toEqual({
      kind: 'hls',
      likelyAd: false,
    });
    expect(classifyMediaResponse('https://pubads.g.doubleclick.net/ads/preroll.m3u8', 'application/x-mpegurl')).toEqual(
      {
        kind: 'hls',
        likelyAd: true,
      },
    );

    const listeners = new Map<string, (params: unknown, sessionId?: string) => void>();
    const fakeCdp: CdpPort = {
      tabId: 1,
      send: vi.fn(),
      on(method, handler) {
        listeners.set(method, handler);
        return () => listeners.delete(method);
      },
    };
    const tap = new NetworkTap(fakeCdp);
    const emit = listeners.get('Network.responseReceived')!;

    emit({
      requestId: 'r1',
      response: { url: 'https://cdn.example/live/master.m3u8', status: 200, mimeType: 'application/vnd.apple.mpegurl' },
    });
    emit({
      requestId: 'r2',
      response: { url: 'https://dead.example/stream.m3u8', status: 404, mimeType: 'application/vnd.apple.mpegurl' },
    });
    emit({
      requestId: 'r3',
      response: { url: 'https://api.store.example/v1/prices', status: 200, mimeType: 'application/json' },
    });
    emit({
      requestId: 'r4',
      response: { url: 'https://api.stripe.com/v1/payment_intents', status: 200, mimeType: 'application/json' },
    });

    expect(tap.mediaStreams()).toHaveLength(2);
    expect(tap.mediaStreams()[1].status).toBe(404);
    expect(tap.jsonEntries()).toHaveLength(1);
    expect(tap.jsonEntries()[0].url).toContain('prices');
    tap.dispose();
  });

  it('deterministically distinguishes live_playing, ad_playing, paused_ready, and dead_or_decoy video elements', () => {
    const live = scoreMediaCandidate(
      'f-live',
      'https://player.example/embed',
      makeVideo({ totalVideoFrames: 100, currentTime: 12.0, duration: null }),
      makeVideo({ totalVideoFrames: 112, currentTime: 12.35, duration: null }),
    );
    expect(live.verdict).toBe('live_playing');
    expect(live.isAdvancing).toBe(true);

    const prerollAd = scoreMediaCandidate(
      'f-ad',
      'https://player.example/embed',
      makeVideo({ totalVideoFrames: 10, currentTime: 2.0, duration: 15, adSignals: ['ad container (div)'] }),
      makeVideo({ totalVideoFrames: 22, currentTime: 2.35, duration: 15, adSignals: ['ad container (div)'] }),
    );
    expect(prerollAd.verdict).toBe('ad_playing');
    expect(prerollAd.likelyAd).toBe(true);

    const paused = scoreMediaCandidate(
      'f-paused',
      'https://player.example/embed',
      makeVideo({ paused: true, totalVideoFrames: 1, currentTime: 0 }),
      makeVideo({ paused: true, totalVideoFrames: 1, currentTime: 0 }),
    );
    expect(paused.verdict).toBe('paused_ready');

    const decoy = scoreMediaCandidate(
      'f-decoy',
      'https://player.example/embed',
      makeVideo({ readyState: 0, videoWidth: 0, videoHeight: 0, totalVideoFrames: 0, currentTime: 0 }),
      makeVideo({ readyState: 0, videoWidth: 0, videoHeight: 0, totalVideoFrames: 0, currentTime: 0 }),
    );
    expect(decoy.verdict).toBe('dead_or_decoy');

    expect(bestMediaVerdict([decoy, prerollAd, paused, live])).toBe('live_playing');
  });

  it('captures player-sized and interstitial ad-flagged frames while skipping small ad banners', () => {
    const vp = { width: 1280, height: 800 };
    expect(shouldCaptureAdFrame({ width: 300, height: 50 }, vp)).toBe(false);
    expect(shouldCaptureAdFrame({ width: 160, height: 600 }, vp)).toBe(false);
    expect(shouldCaptureAdFrame({ width: 640, height: 360 }, vp)).toBe(true);
    expect(shouldCaptureAdFrame({ width: 900, height: 600 }, vp)).toBe(true);
  });
});
