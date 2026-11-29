import type {
  ChannelItem,
  ChannelsApiResponse,
  ChannelsStats,
  RawApiChannel,
} from '@/types/tv';

export const UPSTREAM_CHANNELS_API = 'https://premiumplugx.com/notimp/shoebpl.php';
const CACHE_TTL_SEC = 300; // 5 minutes

let memoryCache: ChannelsApiResponse | null = null;

export function normalizeChannel(raw: RawApiChannel, idx: number): ChannelItem | null {
  const url = String(raw.mpd_url ?? raw.url ?? '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;

  const id = String(raw.id ?? idx).trim();
  const name = String(raw.name ?? `Channel ${id}`).trim();
  const group = String(raw.group ?? 'Others').trim() || 'Others';
  const logo = String(raw.logo ?? '').trim();
  const ua = String(raw.user_agent ?? 'okhttp/4.2.2').trim();

  const hdrs = raw.headers ?? {};
  const cookie = String(hdrs.cookie ?? hdrs.Cookie ?? '').trim();

  const ckRaw = String(raw.clearkey ?? '').trim();
  const validPairs: string[] = [];
  if (ckRaw) {
    for (const pair of ckRaw.split(',')) {
      const [rawKid, rawKey] = pair.trim().split(':', 2);
      if (rawKid && rawKey) {
        const kid = rawKid.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
        const key = rawKey.replace(/[^a-fA-F0-9]/g, '').toLowerCase();
        if (kid.length === 32 && key.length === 32) {
          validPairs.push(`${kid}:${key}`);
        }
      }
    }
  }
  const clearkey = validPairs.join(',');

  let pathLower = url.toLowerCase();
  let host = '';
  try {
    const u = new URL(url);
    pathLower = u.pathname.toLowerCase();
    host = u.hostname.toLowerCase();
  } catch {
    /* keep raw url lower */
  }

  const rawType = String(raw.type ?? 'dash')
    .trim()
    .toLowerCase();
  const streamType: 'dash' | 'hls' = pathLower.includes('.m3u8')
    ? 'hls'
    : pathLower.includes('.mpd')
      ? 'dash'
      : rawType === 'hls'
        ? 'hls'
        : 'dash';

  let cookieExp: number | null = null;
  const expMatch = /\bexp=(\d+)/i.exec(cookie) || /\bexp=(\d+)/i.exec(url);
  if (expMatch?.[1]) cookieExp = Number(expMatch[1]);

  const isHd = /\b(?:HD|FHD|4K|UHD)\b/i.test(name);

  return {
    uid: `${id}_${idx}`,
    id,
    name,
    group,
    logo,
    user_agent: ua,
    type: streamType,
    mpd_url: url,
    cookie,
    cookie_exp: cookieExp,
    clearkey,
    drm_count: validPairs.length,
    has_drm: validPairs.length > 0,
    is_hd: isHd,
    host,
  };
}

export async function getChannelsPayload(force = false): Promise<ChannelsApiResponse> {
  const nowSec = Math.floor(Date.now() / 1000);

  if (memoryCache && memoryCache.channels.length > 0) {
    const age = nowSec - memoryCache.fetched_at;
    if (!force && age >= 0 && age < CACHE_TTL_SEC) {
      return {
        ...memoryCache,
        source: 'cache',
        cache_age: age,
      };
    }
  }

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 18000);
    const res = await fetch(UPSTREAM_CHANNELS_API, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'PlugxJioWeb-TS/2.0',
      },
      signal: ac.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const list = (await res.json()) as RawApiChannel[];
      if (Array.isArray(list) && list.length > 0) {
        const channels: ChannelItem[] = [];
        const groups: Record<string, number> = {};
        const stats: ChannelsStats = { total: 0, dash: 0, hls: 0, drm: 0, free: 0, hd: 0 };

        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (!item || typeof item !== 'object') continue;
          const norm = normalizeChannel(item, i);
          if (!norm) continue;
          channels.push(norm);
          groups[norm.group] = (groups[norm.group] ?? 0) + 1;
          stats.total++;
          if (norm.type === 'hls') stats.hls++;
          else stats.dash++;
          if (norm.has_drm) stats.drm++;
          else stats.free++;
          if (norm.is_hd) stats.hd++;
        }

        const sortedGroups: Record<string, number> = {};
        Object.entries(groups)
          .sort((a, b) => b[1] - a[1])
          .forEach(([k, v]) => {
            sortedGroups[k] = v;
          });

        const payload: ChannelsApiResponse = {
          ok: true,
          fetched_at: nowSec,
          source: 'live',
          cache_age: 0,
          stale: false,
          stats,
          groups: sortedGroups,
          channels,
        };
        memoryCache = payload;
        return payload;
      }
    }
    throw new Error(`Upstream API HTTP ${res.status}`);
  } catch (err) {
    if (memoryCache) {
      return {
        ...memoryCache,
        source: 'stale_cache',
        stale: true,
        cache_age: nowSec - memoryCache.fetched_at,
        warn: (err as Error).message,
      };
    }
    return {
      ok: false,
      fetched_at: nowSec,
      source: 'live',
      cache_age: 0,
      stale: false,
      stats: { total: 0, dash: 0, hls: 0, drm: 0, free: 0, hd: 0 },
      groups: {},
      channels: [],
      err: (err as Error).message || 'Failed to fetch channels',
    };
  }
}

export function buildM3uText(
  channels: ChannelItem[],
  opts: { group?: string; hdOnly?: boolean; q?: string } = {},
): string {
  const fg = (opts.group ?? '').trim().toLowerCase();
  const hdOnly = Boolean(opts.hdOnly);
  const q = (opts.q ?? '').trim().toLowerCase();

  const lines: string[] = ['#EXTM3U'];

  for (const ch of channels) {
    if (fg && fg !== 'all' && ch.group.toLowerCase() !== fg) continue;
    if (hdOnly && !ch.is_hd) continue;
    if (q) {
      const hay = `${ch.name} ${ch.id} ${ch.group}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const safeName = ch.name.replace(/[\r\n,]/g, ' ');
    const safeGroup = ch.group.replace(/"/g, "'").replace(/[\r\n]/g, ' ');
    const safeLogo = ch.logo.replace(/["\r\n]/g, '');
    const safeId = ch.id.replace(/["\r\n]/g, '');

    lines.push(
      `#EXTINF:-1 tvg-id="${safeId}" tvg-name="${safeName.replace(/"/g, "'")}" tvg-logo="${safeLogo}" group-title="${safeGroup}",${safeName}`,
    );
    if (ch.type === 'dash') {
      lines.push('#KODIPROP:inputstream.adaptive.manifest_type=mpd');
    }
    if (ch.clearkey) {
      lines.push('#KODIPROP:inputstream.adaptive.license_type=clearkey');
      lines.push(`#KODIPROP:inputstream.adaptive.license_key=${ch.clearkey}`);
    }
    if (ch.user_agent) {
      lines.push(`#EXTVLCOPT:http-user-agent=${ch.user_agent}`);
    }

    let playUrl = ch.mpd_url;
    if (ch.cookie) {
      const ckClean = ch.cookie.replace(/^__hdnea__=/i, '');
      lines.push(`#EXTHTTP:{"Cookie":"__hdnea__=${ckClean}"}`);
      playUrl += `|Cookie=${encodeURIComponent(`__hdnea__=${ckClean}`)}`;
    }
    lines.push(playUrl);
  }

  return lines.join('\n') + '\n';
}
