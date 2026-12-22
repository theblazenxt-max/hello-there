/**
 * Ultra Proxy Engine with Indian IP / Geo-CDN Identity & Multi-Variant Fallback
 * Adapted from https://github.com/premiumplugx-arch/friendly-hello + jiobts JioTV Akamai fixes.
 *
 * Handles:
 *   - Any HTTP method + request body passthrough
 *   - HTTP Range requests (206 passthrough) so players can seek
 *   - Indian CDN geo-IP header & identity presets (JioTV Akamai, JioCinema, SonyLiv, Hotstar mobile UA, FanCode)
 *   - Optional Indian upstream relay (process.env.INDIAN_PROXY_URL) for non-Indian cloud edge PoPs
 *   - HLS (.m3u8) rewriting + parent query token inheritance (acl=/* / hdnea)
 *   - MPEG-DASH (.mpd) rewriting with XML-safe &amp; escaping + raw=1 passthrough mode for Shaka Player
 *   - Subtitle (.vtt) & HTML rewriting
 *   - Manual redirect chasing so redirect targets stay proxied
 *   - Automatic identity fallback retries (Preset -> VLC/okhttp -> Lavf) on 401/403
 *   - SSRF guard blocking loopback/private/link-local targets
 */

import { requireChannelApiAuth } from './channel-api-auth.server';
import { privateApiHeaders } from './api-security';

export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const JIOTV_MOBILE_UA = 'okhttp/4.2.2';

const SONY_UA = DEFAULT_UA;
const SONY_ORIGIN = 'https://www.sonyliv.com';
const SONY_REFERER = 'https://www.sonyliv.com/';

const HOTSTAR_UA = 'Hotstar;in.startv.hotstar/25.02.24.8.11169@Premium Plugx(Android/15)';
const HOTSTAR_ORIGIN = 'https://www.hotstar.com';
const HOTSTAR_REFERER = 'https://www.hotstar.com/';

const JIO_ORIGIN = 'https://www.jiocinema.com';
const JIO_REFERER = 'https://www.jiocinema.com/';

const SONY_HOSTS = ['slivcdn.com', 'sonydaimenew.akamaized.net'];
const HOTSTAR_MOBILE_UA_HOSTS = ['jcevents.hotstar.com', 'livetv.hotstar.com', 'live09p.hotstar.com'];
const JIOTV_DIRECT_CDN_HOSTS = [
  'jiotvmblive.cdn.jio.com',
  'jiotvpllive.cdn.jio.com',
  'jiotvbpkmob.cdn.jio.com',
  'nw18live.cdn.jio.com',
];

const suffixMatch = (host: string, list: string[]) =>
  list.some((s) => host === s || host.endsWith('.' + s));

const isSonyHost = (h: string) => suffixMatch(h, SONY_HOSTS);
const isHotstarHost = (h: string) => suffixMatch(h, ['hotstar.com']);
const needsHotstarMobileUA = (h: string) => suffixMatch(h, HOTSTAR_MOBILE_UA_HOSTS);
const isJioTvCdnHost = (h: string) => suffixMatch(h, JIOTV_DIRECT_CDN_HOSTS);
const isJioHost = (h: string) => suffixMatch(h, ['jiocinema.com', 'jio.com']);

function envVar(name: string): string | undefined {
  return (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[
    name
  ];
}

function configuredAllowlist(): string[] {
  return (envVar('PROXY_ALLOWED_HOSTS') ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function configuredKey(): string | undefined {
  return envVar('PROXY_KEY');
}

/** Optional external Indian-IP HTTP relay URL, e.g. https://in-relay.example.com/proxy */
function configuredIndianRelay(): string | undefined {
  return envVar('INDIAN_PROXY_URL')?.trim() || undefined;
}

/* Refuse anything that could reach private/loopback infrastructure rather than the internet. */
const PRIVATE_RE =
  /^(localhost|.*\.local|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i;

export function hostRefusal(host: string): string | null {
  let h = host.toLowerCase().replace(/\.$/, '');
  try {
    h = new URL(`http://${h}`).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return 'Target host is not routable';
  }
  // CDN targets use DNS names. Reject IP literals, including alternate numeric
  // IPv4 spellings and IPv4-mapped IPv6, instead of an incomplete private-IP list.
  if (!h || PRIVATE_RE.test(h) || h.includes(':') || /^\d+(\.\d+){3}$/.test(h) ||
      suffixMatch(h, ['localhost', 'local', 'internal', 'home.arpa'])) {
    return 'Target host is not routable';
  }
  const allow = configuredAllowlist();
  if (allow.length && !suffixMatch(h, allow)) return 'Host not allowed';
  return null;
}

export function corsHeaders(): Record<string, string> {
  return {
    ...privateApiHeaders,
  };
}

type Identity = {
  ua: string;
  referer?: string | undefined;
  origin?: string | undefined;
  skipBrowserHeaders?: boolean | undefined;
};

function identityFor(host: string, ua: string, ref: string, origin: string): Identity {
  // JioTV live Akamai/BPK CDNs return 403 when browser Referer/Origin are sent — use okhttp/4.2.2 without them
  if (isJioTvCdnHost(host)) {
    return {
      ua: ua && ua !== 'Premium Plugx' && ua !== '@shoebbro' ? ua : JIOTV_MOBILE_UA,
      referer: ref || undefined,
      origin: origin || undefined,
      skipBrowserHeaders: !ref && !origin,
    };
  }
  if (isSonyHost(host)) {
    return { ua: ua || SONY_UA, referer: ref || SONY_REFERER, origin: origin || SONY_ORIGIN };
  }
  if (needsHotstarMobileUA(host)) {
    return {
      ua: ua || HOTSTAR_UA,
      referer: ref || HOTSTAR_REFERER,
      origin: origin || HOTSTAR_ORIGIN,
    };
  }
  if (isHotstarHost(host)) {
    return {
      ua: ua || DEFAULT_UA,
      referer: ref || HOTSTAR_REFERER,
      origin: origin || HOTSTAR_ORIGIN,
    };
  }
  if (/(^|\.)fancode\.com$/i.test(host)) {
    return {
      ua: ua || DEFAULT_UA,
      referer: ref || 'https://www.fancode.com/',
      origin: origin || 'https://www.fancode.com',
    };
  }
  if (isJioHost(host)) {
    return { ua: ua || DEFAULT_UA, referer: ref || JIO_REFERER, origin: origin || JIO_ORIGIN };
  }
  let refOrigin = 'https://' + host;
  if (ref) {
    try {
      refOrigin = new URL(ref).origin;
    } catch {
      /* keep derived origin */
    }
  }
  return {
    ua: ua || DEFAULT_UA,
    referer: ref || 'https://' + host + '/',
    origin: origin || refOrigin,
  };
}

function extrasFrom(params: URLSearchParams): string {
  const keep = ['cookie', 'ref', 'ua', 'origin', 'key', 'mode', 'raw', 'timeout', 'retries'];
  const out: string[] = [];
  for (const k of keep) {
    const v = params.get(k);
    if (v) out.push(`${k}=${encodeURIComponent(v)}`);
  }
  for (const [k, v] of params.entries()) {
    if (k.startsWith('h.')) out.push(`${encodeURIComponent(k)}=${encodeURIComponent(v)}`);
  }
  return out.length ? '&' + out.join('&') : '';
}

function makeWrapper(baseUrl: URL, proxyBase: string, extras: string) {
  const parentQuery = baseUrl.search;
  const toAbs = (ref: string) => {
    const u = new URL(ref, baseUrl);
    if (!u.search && parentQuery) u.search = parentQuery;
    return u.toString();
  };
  return (ref: string) => proxyBase + '?u=' + encodeURIComponent(toAbs(ref)) + extras;
}

export function rewriteHls(text: string, baseUrl: URL, proxyBase: string, extras: string) {
  const wrap = makeWrapper(baseUrl, proxyBase, extras);
  return text
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) return line.replace(/URI="([^"]+)"/g, (_, u: string) => `URI="${wrap(u)}"`);
      return wrap(t);
    })
    .join('\n');
}

function xmlEscapeUrl(url: string): string {
  return url.replace(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/gi, '&amp;');
}

export function rewriteDash(text: string, baseUrl: URL, proxyBase: string, extras: string) {
  const wrap = makeWrapper(baseUrl, proxyBase, extras);
  const safeWrap = (v: string) => xmlEscapeUrl(wrap(v).replace(/%24/g, '$'));
  let out = text.replace(
    /<BaseURL[^>]*>([\s\S]*?)<\/BaseURL>/g,
    (m, inner: string) => m.replace(inner, safeWrap(inner.trim())),
  );
  out = out.replace(
    /\b(initialization|media|sourceURL)="([^"]+)"/g,
    (_m, attr: string, val: string) => `${attr}="${safeWrap(val)}"`,
  );
  return out;
}

export function rewriteVtt(text: string, baseUrl: URL, proxyBase: string, extras: string) {
  const wrap = makeWrapper(baseUrl, proxyBase, extras);
  return text.replace(/https?:\/\/[^\s"')]+/g, (u) => wrap(u));
}

export function rewriteHtml(text: string, baseUrl: URL, proxyBase: string, extras: string) {
  const wrap = makeWrapper(baseUrl, proxyBase, extras);
  return text.replace(
    /\b(href|src|action|poster)=("|')(?!#|javascript:|data:|mailto:)([^"']+)\2/gi,
    (_m, attr: string, q: string, val: string) => `${attr}=${q}${wrap(val)}${q}`,
  );
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-authorization',
  'proxy-authenticate',
  'te',
  'trailer',
  'host',
  'content-length',
]);

/** Extract a public Indian client IP if present on incoming edge request (helpful for geo-aware CDNs). */
function indianForwardedIp(request: Request): string | null {
  const country = (
    request.headers.get('cf-ipcountry') ||
    request.headers.get('x-vercel-ip-country') ||
    ''
  ).toUpperCase();
  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-real-ip') ||
    (request.headers.get('x-forwarded-for') || '').split(',')[0]?.trim() ||
    '';

  if (country === 'IN' && clientIp && !PRIVATE_RE.test(clientIp)) {
    return clientIp;
  }
  return null;
}

export async function handleProxy(request: Request): Promise<Response> {
  const authRefusal = await requireChannelApiAuth(request);
  if (authRefusal) return authRefusal;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', {
      status: 405, headers: { ...corsHeaders(), Allow: 'GET, HEAD' },
    });
  }
  const started = Date.now();
  const reqUrl = new URL(request.url);
  const p = reqUrl.searchParams;

  const requiredKey = configuredKey();
  if (requiredKey && p.get('key') !== requiredKey) {
    return new Response('Unauthorized', { status: 401, headers: corsHeaders() });
  }

  const target = p.get('u') || p.get('url');
  if (!target) return new Response('Missing ?u=', { status: 400, headers: corsHeaders() });

  let targetUrl: URL;
  try {
    targetUrl = new URL(target);
  } catch {
    return new Response('Invalid url', { status: 400, headers: corsHeaders() });
  }
  if (!/^https?:$/.test(targetUrl.protocol) || targetUrl.username || targetUrl.password) {
    return new Response('Only http(s) targets', { status: 400, headers: corsHeaders() });
  }
  const refusal = hostRefusal(targetUrl.hostname);
  if (refusal) return new Response(refusal, { status: 403, headers: corsHeaders() });

  const cookie = p.get('cookie') || p.get('ck') || '';
  const identity = identityFor(
    targetUrl.hostname,
    p.get('ua') || '',
    p.get('ref') || '',
    p.get('origin') || '',
  );

  const headers = new Headers({
    'User-Agent': identity.ua,
    Accept: '*/*',
  });
  if (!identity.skipBrowserHeaders) {
    if (identity.referer) headers.set('Referer', identity.referer);
    if (identity.origin) headers.set('Origin', identity.origin);
    headers.set('Accept-Language', 'en-US,en;q=0.9');
  }
  if (cookie) {
    const cleanCookie = /^__hdnea__=/i.test(cookie) || cookie.includes('=')
      ? cookie
      : `__hdnea__=${cookie}`;
    headers.set('Cookie', cleanCookie);
  }

  // Forward verified Indian client IP only when explicitly opted-in via FORWARD_CLIENT_IP=1
  const inIp = envVar('FORWARD_CLIENT_IP') === '1' ? indianForwardedIp(request) : null;
  if (inIp) {
    headers.set('X-Forwarded-For', inIp);
    headers.set('X-Real-IP', inIp);
  }

  for (const name of ['range', 'if-none-match', 'if-modified-since', 'content-type']) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  for (const [k, v] of p.entries()) {
    if (!k.startsWith('h.')) continue;
    const name = k.slice(2);
    if (!name || HOP_BY_HOP.has(name.toLowerCase())) continue;
    headers.set(name, v);
  }

  const timeoutMs = Math.min(Math.max(Number(p.get('timeout') ?? 20000) || 20000, 1000), 60000);
  const retries = Math.min(Math.max(Number(p.get('retries') ?? 2) || 0, 0), 5);
  const method = request.method.toUpperCase();
  const bodyBuf = method === 'GET' || method === 'HEAD' ? undefined : await request.arrayBuffer();

  // Optional external Indian IP HTTP relay if configured in env for non-Indian cloud regions
  const indianRelay = configuredIndianRelay();
  const relayPrefix = indianRelay
    ? indianRelay + (indianRelay.includes('?') ? '&' : '?') + 'url='
    : '';

  let currentUrl = targetUrl;
  let upstream: Response | null = null;
  let lastError = '';
  const hops: string[] = [];

  const userPinned = p.get('ua') && p.get('ua') !== 'Premium Plugx' && p.get('ua') !== '@shoebbro';
  const variants: Array<(h: Headers) => void> = [() => {}];
  if (!userPinned) {
    variants.push((h) => {
      h.delete('Referer');
      h.delete('Origin');
      h.set('User-Agent', JIOTV_MOBILE_UA);
    });
    variants.push((h) => {
      h.delete('Referer');
      h.delete('Origin');
      h.set('User-Agent', 'VLC/3.0.20 LibVLC/3.0.20');
    });
    variants.push((h) => {
      h.delete('Referer');
      h.delete('Origin');
      h.delete('Accept-Language');
      h.set('User-Agent', 'Lavf/60.3.100');
    });
  }

  let variantIdx = Math.min(Math.max(Number(p.get('idv') ?? 0) || 0, 0), variants.length - 1);
  variantLoop: for (; variantIdx < variants.length; variantIdx++) {
    variants[variantIdx]?.(headers);
    outer: for (let attempt = 0; attempt <= retries; attempt++) {
      currentUrl = targetUrl;
      for (let hop = 0; hop < 6; hop++) {
        const ac = new AbortController();
        const timer = setTimeout(() => ac.abort(), timeoutMs);
        try {
          const fetchTarget =
            relayPrefix && (isJioHost(currentUrl.hostname) || p.get('force_relay') === '1')
              ? relayPrefix +
                encodeURIComponent(currentUrl.toString()) +
                (cookie ? '&ck=' + encodeURIComponent(cookie) + '&cookie=' + encodeURIComponent(cookie) : '') +
                (identity.ua ? '&ua=' + encodeURIComponent(identity.ua) : '')
              : currentUrl.toString();

          const res = await fetch(fetchTarget, {
            method,
            headers,
            body: bodyBuf ?? null,
            redirect: 'manual',
            signal: ac.signal,
          });
          clearTimeout(timer);
          const loc = res.headers.get('location');
          if (res.status >= 300 && res.status < 400 && loc) {
            const next = new URL(loc, currentUrl);
            if (!/^https?:$/.test(next.protocol) || next.username || next.password || hostRefusal(next.hostname)) {
              return new Response('Redirect to blocked host', {
                status: 403,
                headers: corsHeaders(),
              });
            }
            hops.push(next.toString());
            currentUrl = next;
            continue;
          }
          upstream = res;
          if (res.status >= 500 || res.status === 429) {
            if (attempt < retries) {
              await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
              continue outer;
            }
          }
          break outer;
        } catch (e) {
          clearTimeout(timer);
          lastError = (e as Error).message;
          if (attempt < retries) {
            await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
            continue outer;
          }
          break outer;
        }
      }
    }
    if (
      upstream &&
      (upstream.status === 401 || upstream.status === 403 || upstream.status === 450) &&
      variantIdx < variants.length - 1
    ) {
      await upstream.body?.cancel().catch(() => {});
      upstream = null;
      continue variantLoop;
    }
    break variantLoop;
  }

  if (!upstream) {
    return new Response('Stream service is temporarily unavailable', {
      status: 502,
      headers: { ...corsHeaders(), 'Content-Type': 'text/plain' },
    });
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  const path = currentUrl.pathname.toLowerCase();
  const proxyBase = reqUrl.origin + reqUrl.pathname;
  let extras = extrasFrom(p);
  if (variantIdx > 0) extras += `&idv=${variantIdx}`;

  const setCookies =
    (upstream.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie?.() || [];
  if (setCookies.length) {
    const jar = new Map<string, string>();
    for (const part of cookie.split(/;\s*/)) {
      const i = part.indexOf('=');
      if (i > 0) jar.set(part.slice(0, i), part.slice(i + 1));
    }
    for (const sc of setCookies) {
      const kv = sc.split(';')[0] ?? '';
      const i = kv.indexOf('=');
      if (i > 0) jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
    const merged = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    extras = extras.replace(/&cookie=[^&]*/, '') + `&cookie=${encodeURIComponent(merged)}`;
  }

  const mode = (p.get('mode') || 'auto').toLowerCase();
  const rawPass = p.get('raw') === '1' || mode === 'raw';

  if (!upstream.ok && upstream.status !== 206 && upstream.status !== 304) {
    const body = await upstream.text().catch(() => '');
    return new Response(body.slice(0, 4000) || `Upstream ${upstream.status}`, {
      status: upstream.status,
      headers: {
        ...corsHeaders(),
        'Content-Type': 'text/plain',
        'X-Proxy-Upstream': String(upstream.status),
        'X-Proxy-Final-Url': currentUrl.toString(),
        'X-Final-URL': currentUrl.toString(),
      },
    });
  }

  const isHls =
    mode === 'hls' ||
    (mode === 'auto' && (path.endsWith('.m3u8') || contentType.includes('mpegurl')));
  const isDash =
    mode === 'dash' ||
    (mode === 'auto' && (path.endsWith('.mpd') || contentType.includes('dash+xml')));
  const isVtt =
    mode === 'vtt' || (mode === 'auto' && (path.endsWith('.vtt') || contentType.includes('text/vtt')));
  const isHtml = mode === 'html';

  // When rawPass=1 is set (used by Shaka Player when responseFilter updates response.uri),
  // return original manifest without rewriting so SegmentTemplate $Number$ / base URLs resolve cleanly.
  if (!rawPass && method !== 'HEAD' && (isHls || isDash || isVtt || isHtml)) {
    const text = await upstream.text();
    const out = isHls
      ? rewriteHls(text, currentUrl, proxyBase, extras)
      : isDash
        ? rewriteDash(text, currentUrl, proxyBase, extras)
        : isVtt
          ? rewriteVtt(text, currentUrl, proxyBase, extras)
          : rewriteHtml(text, currentUrl, proxyBase, extras);
    const ct = isHls
      ? 'application/vnd.apple.mpegurl'
      : isDash
        ? 'application/dash+xml'
        : isVtt
          ? 'text/vtt'
          : 'text/html; charset=utf-8';
    return new Response(out, {
      status: 200,
      headers: {
        ...corsHeaders(),
        'Content-Type': ct,
        'Cache-Control': 'no-store, private',
        'X-Proxy-Final-Url': currentUrl.toString(),
        'X-Final-URL': currentUrl.toString(),
        'X-Proxy-Ms': String(Date.now() - started),
      },
    });
  }

  const outHeaders = new Headers();
  upstream.headers.forEach((v, k) => {
    const lk = k.toLowerCase();
    if (HOP_BY_HOP.has(lk)) return;
    if (lk === 'content-encoding') return;
    if (lk === 'content-security-policy' || lk === 'x-frame-options') return;
    if (lk.startsWith('access-control-')) return;
    outHeaders.set(k, v);
  });
  for (const [k, v] of Object.entries(corsHeaders())) outHeaders.set(k, v);
  outHeaders.delete('set-cookie');
  if (isDash) outHeaders.set('Content-Type', 'application/dash+xml');
  else if (isHls) outHeaders.set('Content-Type', 'application/vnd.apple.mpegurl');
  outHeaders.set('X-Proxy-Final-Url', currentUrl.toString());
  outHeaders.set('X-Final-URL', currentUrl.toString());
  outHeaders.set('X-Proxy-Ms', String(Date.now() - started));

  return new Response(method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: outHeaders,
  });
}

export function proxyHandlers() {
  const any = async ({ request }: { request: Request }) => handleProxy(request);
  return {
    GET: any,
    POST: any,
    PUT: any,
    PATCH: any,
    DELETE: any,
    HEAD: any,
    OPTIONS: any,
  };
}
