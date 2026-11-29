import { QueryClient } from '@tanstack/react-query';
import { createRouter, rootRouteId } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';

import { normalizeChannel } from '@/lib/channels-service';
import { hostRefusal, rewriteDash } from '@/lib/proxy-engine';
import { routeTree } from '@/routeTree.gen';

describe('App routing & core services', () => {
  it('matches / and API routes', () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes('/').at(-1)?.routeId).not.toBe(rootRouteId);
    expect(router.matchRoutes('/api/channels').at(-1)?.routeId).toBe('/api/channels');
    expect(router.matchRoutes('/api/public/proxy').at(-1)?.routeId).toBe('/api/public/proxy');
  });

  it('normalizes HLS .m3u8 channels even when tagged dash', () => {
    const ch = normalizeChannel(
      {
        id: '100',
        name: 'Test Movie HD',
        group: 'Movies',
        type: 'dash',
        mpd_url: 'https://jiotvmblive.cdn.jio.com/bpk-tv/test/index.m3u8',
        clearkey: '0123456789abcdef0123456789abcdef:fedcba9876543210fedcba9876543210',
      },
      0,
    );
    expect(ch?.type).toBe('hls');
    expect(ch?.is_hd).toBe(true);
    expect(ch?.has_drm).toBe(true);
  });

  it('blocks private hosts in SSRF guard and preserves DASH placeholders XML-safely', () => {
    expect(hostRefusal('127.0.0.1')).toBeTruthy();
    expect(hostRefusal('jiotvmblive.cdn.jio.com')).toBeNull();
    const out = rewriteDash(
      '<SegmentTemplate media="seg-$Number$.m4s" initialization="init.mp4"/>',
      new URL('https://jiotvmblive.cdn.jio.com/bpk-tv/a/index.mpd'),
      'https://example.com/api/public/proxy',
      '&cookie=__hdnea__%3D1',
    );
    expect(out).toContain('$Number$');
    expect(out).toContain('&amp;cookie=');
  });
});
