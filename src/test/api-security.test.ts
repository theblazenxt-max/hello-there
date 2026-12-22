import { describe, expect, it } from 'vitest';
import { channelRequestRefusal, retiredChannelsEndpoint } from '@/lib/api-security';
import { handleProxy, hostRefusal } from '@/lib/proxy-engine';
import { requireChannelApiAuth } from '@/lib/channel-api-auth.server';

describe('Channel access security', () => {
  it('always returns an error for the retired endpoint', async () => {
    const response = retiredChannelsEndpoint();
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ ok: false, err: 'This endpoint is permanently disabled.' });
    expect(response.headers.get('cache-control')).toContain('no-store');
  });
  it('blocks direct browser navigation', () => {
    expect(channelRequestRefusal(new Request('https://app.test/api/playlist', {
      headers: { 'sec-fetch-mode': 'navigate' },
    }))?.status).toBe(403);
  });
  it('blocks cross-origin callers even when they claim same-origin', () => {
    expect(channelRequestRefusal(new Request('https://app.test/api/playlist', {
      headers: { origin: 'https://other.test', 'sec-fetch-site': 'same-origin' },
    }))?.status).toBe(403);
  });
  it('rejects missing and malformed authentication before any channel fetch', async () => {
    for (const authorization of ['', 'Bearer fake']) {
      const response = await requireChannelApiAuth(new Request('https://app.test/api/playlist', {
        headers: { authorization },
      }));
      expect(response?.status).toBe(401);
    }
  });
  it('protects both proxies without allowing public CORS', async () => {
    for (const path of ['/api/proxy', '/api/public/proxy']) {
      const response = await handleProxy(new Request(`https://app.test${path}?u=https://example.com`));
      expect(response.status).toBe(401);
      expect(response.headers.has('access-control-allow-origin')).toBe(false);
    }
  });
  it('blocks private infrastructure and alternate IP encodings', () => {
    for (const host of ['localhost.', 'sub.localhost', 'metadata.internal',
      '127.0.0.1', '2130706433', '0x7f000001', '[::1]', '[::ffff:127.0.0.1]', '100.100.100.200']) {
      expect(hostRefusal(host), host).toBeTruthy();
    }
    expect(hostRefusal('jiotvmblive.cdn.jio.com')).toBeNull();
  });
});