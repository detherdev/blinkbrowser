// Per-tab selective CDP Network ring buffer for JSON API payloads and media stream manifests (.m3u8 / .mpd).
// Automatically skips sensitive authentication, banking, and payment processor URLs.
import type { CdpPort } from '../ports';

export const MAX_JSON_ENTRIES = 30;
export const MAX_MEDIA_ENTRIES = 40;
export const MAX_JSON_BYTES = 2 * 1024 * 1024;

export type MediaStreamKind = 'hls' | 'dash' | 'progressive' | 'segment';

export interface MediaTapEntry {
  url: string;
  mimeType: string;
  kind: MediaStreamKind;
  status: number;
  likelyAd: boolean;
  at: number;
}

export interface JsonTapEntry {
  requestId: string;
  sessionId?: string;
  url: string;
  status: number;
  mimeType: string;
  contentLength: number;
  at: number;
}

const SENSITIVE_URL_RE =
  /(stripe\.com|braintreegateway\.com|braintreepayments\.com|paypal\.com|adyen\.com|shop\.app|checkout\.shopify\.com|\/(login|signin|sign-in|auth|oauth|token|password|checkout|payment|billing|card|wallet)\b)/i;

const AD_MEDIA_URL_RE =
  /(\/ads?\/|\/adstream\/|\/preroll|\/vast|\/vmap|doubleclick\.net|googlesyndication\.com|imasdk\.googleapis\.com|dai\.google\.com|cust_params=)/i;

/** Returns true when a URL touches auth/payment/credential surfaces and must never be tapped. */
export function isSensitiveTapUrl(url: string): boolean {
  return SENSITIVE_URL_RE.test(url);
}

/** Classifies a network response as a media stream manifest/segment if applicable. */
export function classifyMediaResponse(
  url: string,
  mimeType: string,
): { kind: MediaStreamKind; likelyAd: boolean } | null {
  const lowerUrl = url.toLowerCase();
  const lowerMime = mimeType.toLowerCase();
  const likelyAd = AD_MEDIA_URL_RE.test(url);

  if (lowerMime.includes('mpegurl') || lowerUrl.includes('.m3u8')) {
    return { kind: 'hls', likelyAd };
  }
  if (lowerMime.includes('dash+xml') || lowerUrl.includes('.mpd')) {
    return { kind: 'dash', likelyAd };
  }
  if (lowerMime === 'video/mp2t' || /\.(ts|m4s)(\?|$)/i.test(lowerUrl)) {
    return { kind: 'segment', likelyAd };
  }
  if (lowerMime.startsWith('video/') || /\.(mp4|webm|mkv)(\?|$)/i.test(lowerUrl)) {
    return { kind: 'progressive', likelyAd };
  }
  return null;
}

interface ResponseReceivedParams {
  requestId: string;
  response?: {
    url?: string;
    status?: number;
    mimeType?: string;
    encodedDataLength?: number;
    headers?: Record<string, string>;
  };
}

export class NetworkTap {
  #json: JsonTapEntry[] = [];
  #media: MediaTapEntry[] = [];
  #offs: Array<() => void> = [];

  constructor(private readonly cdp: CdpPort) {
    this.#offs.push(
      cdp.on('Network.responseReceived', (params, sessionId) => {
        this.#onResponse(params as ResponseReceivedParams, sessionId);
      }),
    );
  }

  #onResponse(params: ResponseReceivedParams, sessionId: string | undefined): void {
    const res = params.response;
    const url = res?.url ?? '';
    if (!url || !/^https?:/i.test(url) || isSensitiveTapUrl(url)) return;

    const mimeType = res?.mimeType ?? '';
    const status = res?.status ?? 0;
    const now = Date.now();

    const media = classifyMediaResponse(url, mimeType);
    if (media) {
      this.#media.push({
        url,
        mimeType,
        kind: media.kind,
        status,
        likelyAd: media.likelyAd,
        at: now,
      });
      if (this.#media.length > MAX_MEDIA_ENTRIES) this.#media.shift();
      return;
    }

    if (mimeType.toLowerCase().includes('application/json') || mimeType.toLowerCase().endsWith('+json')) {
      const lengthHeader = Number(res?.headers?.['content-length'] ?? res?.headers?.['Content-Length'] ?? 0);
      const contentLength =
        Number.isFinite(lengthHeader) && lengthHeader > 0 ? lengthHeader : (res?.encodedDataLength ?? 0);
      if (contentLength > MAX_JSON_BYTES) return;
      this.#json.push({
        requestId: params.requestId,
        sessionId,
        url,
        status,
        mimeType,
        contentLength,
        at: now,
      });
      if (this.#json.length > MAX_JSON_ENTRIES) this.#json.shift();
    }
  }

  /** Recent captured media manifests and video streams, newest last. */
  mediaStreams(): MediaTapEntry[] {
    return [...this.#media];
  }

  /** Recent captured JSON API response metadata, newest last. */
  jsonEntries(): JsonTapEntry[] {
    return [...this.#json];
  }

  /** Reads a tapped JSON response body on demand via CDP (bounded to MAX_JSON_BYTES). */
  async readJsonBody(entry: JsonTapEntry): Promise<unknown | null> {
    try {
      const { body, base64Encoded } = await this.cdp.send<{ body: string; base64Encoded?: boolean }>(
        entry.sessionId,
        'Network.getResponseBody',
        { requestId: entry.requestId },
        3_000,
      );
      const text = base64Encoded ? atob(body) : body;
      if (text.length > MAX_JSON_BYTES) return null;
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  clear(): void {
    this.#json = [];
    this.#media = [];
  }

  dispose(): void {
    this.#offs.forEach(off => off());
    this.#offs = [];
    this.clear();
  }
}
