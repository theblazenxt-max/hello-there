export type StreamFormat = 'dash' | 'hls';

export type LibraryMode = 'all' | 'fav' | 'recent' | 'hd' | 'drm' | 'hls';

export type SortMode = 'default' | 'name' | 'hd' | 'id' | 'viewers';

export type ZoomMode = 'fit' | 'fill' | 'cover' | 'zoom';

export interface RawApiChannel {
  id?: string | number;
  name?: string;
  group?: string;
  logo?: string;
  user_agent?: string;
  type?: string;
  mpd_url?: string;
  url?: string;
  headers?: {
    cookie?: string;
    Cookie?: string;
    [k: string]: string | undefined;
  };
  expires_in?: number | null;
  clearkey?: string;
}

export interface ChannelItem {
  uid: string;
  id: string;
  name: string;
  group: string;
  logo: string;
  user_agent: string;
  type: StreamFormat;
  mpd_url: string;
  cookie: string;
  cookie_exp: number | null;
  clearkey: string;
  drm_count: number;
  has_drm: boolean;
  is_hd: boolean;
  host: string;
}

export interface ChannelsStats {
  total: number;
  dash: number;
  hls: number;
  drm: number;
  free: number;
  hd: number;
}

export interface ChannelsApiResponse {
  ok: boolean;
  fetched_at: number;
  source: 'live' | 'cache' | 'stale_cache';
  cache_age: number;
  stale: boolean;
  warn?: string;
  stats: ChannelsStats;
  groups: Record<string, number>;
  channels: ChannelItem[];
  err?: string;
}
