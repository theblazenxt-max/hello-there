import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import {
  Download,
  Eye,
  Flame,
  Film,
  Folder,
  History,
  KeyRound,
  LayoutGrid,
  List as ListIcon,
  Lock,
  Menu,
  Radio,
  RefreshCw,
  Search,
  Send,
  Server,
  Shuffle,
  Star,
  Trash2,
  Tv,
  Waves,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChannelCard } from '@/components/ChannelCard';
import { ShakaPlayerOverlay } from '@/components/ShakaPlayerOverlay';
import { StreamInfoModal } from '@/components/StreamInfoModal';
import { useLiveViewers } from '@/hooks/use-live-viewers';
import { topWatched } from '@/lib/live-viewers';
import { fetchChannelsFeed, fetchPlaylist } from '@/lib/channel-api';
import { supabase } from '@/integrations/supabase/client';
import type {
  ChannelItem,
  ChannelsApiResponse,
  LibraryMode,
  SortMode,
} from '@/types/tv';

export const Route = createFileRoute('/_authenticated/')({
  head: () => ({
    meta: [
      { title: 'PlugxJio Web — Live TV Control Center' },
      { name: 'description', content: 'Watch your live channels securely with PlugxJio.' },
      { property: 'og:title', content: 'PlugxJio Web — Live TV Control Center' },
      { property: 'og:description', content: 'Watch your live channels securely with PlugxJio.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: IndexPage,
});

const BATCH_SIZE = 120;
const TELEGRAM_URL = 'https://t.me/+27i16q_PeVRmNzFl';
const CONTINUE_LIMIT = 12;
const TRENDING_LIMIT = 10;

function readStorageList(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function IndexPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signOut = async () => {
    setActiveChannel(null);
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: '/auth', search: { redirect: '/' }, replace: true });
  };
  const [libraryMode, setLibraryMode] = useState<LibraryMode>('all');
  const [activeGroup, setActiveGroup] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [hdOnly, setHdOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [listView, setListView] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [favorites, setFavorites] = useState<string[]>(() => readStorageList('plugxjio_ts_favs'));
  const [recentUids, setRecentUids] = useState<string[]>(() =>
    readStorageList('plugxjio_ts_recent'),
  );
  const [renderedCount, setRenderedCount] = useState(BATCH_SIZE);

  const [activeChannel, setActiveChannel] = useState<ChannelItem | null>(null);
  const [infoChannel, setInfoChannel] = useState<ChannelItem | null>(null);
  const [syncingForce, setSyncingForce] = useState(false);
  const [relayUrl, setRelayUrl] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return localStorage.getItem('plugxjio_relay_url') || '';
    } catch {
      return '';
    }
  });
  const [relayModalOpen, setRelayModalOpen] = useState(false);
  const [relayDraft, setRelayDraft] = useState('');

  const live = useLiveViewers(activeChannel?.id ?? null);
  const viewerCounts = live.counts;

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const { data, isLoading, refetch } = useQuery<ChannelsApiResponse>({
    queryKey: ['channels-feed'],
    queryFn: () => fetchChannelsFeed(),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const allChannels = data?.channels ?? [];
  const groupsMap = data?.groups ?? {};
  const stats = data?.stats ?? { total: 0, dash: 0, hls: 0, drm: 0, free: 0, hd: 0 };

  const forceSyncApi = async () => {
    setSyncingForce(true);
    try {
      const fresh = await fetchChannelsFeed(true);
      if (fresh.ok) {
        await refetch();
        toast.success(`Synced ${fresh.channels.length} channels from API!`);
      } else {
        toast.error(fresh.err ?? 'Sync failed');
      }
    } catch {
      toast.error('Network error syncing API');
    } finally {
      setSyncingForce(false);
    }
  };

  const toggleFavorite = useCallback((uid: string) => {
    setFavorites((prev) => {
      const exists = prev.includes(uid);
      const next = exists ? prev.filter((id) => id !== uid) : [uid, ...prev];
      try {
        localStorage.setItem('plugxjio_ts_favs', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      toast[exists ? 'info' : 'success'](
        exists ? 'Removed from Favorites' : 'Added to Favorites',
      );
      return next;
    });
  }, []);

  const handlePlayChannel = useCallback((ch: ChannelItem) => {
    setActiveChannel(ch);
    setRecentUids((prev) => {
      const next = [ch.uid, ...prev.filter((u) => u !== ch.uid)].slice(0, 40);
      try {
        localStorage.setItem('plugxjio_ts_recent', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const favSet = useMemo(() => new Set(favorites), [favorites]);
  const recentSet = useMemo(() => new Set(recentUids), [recentUids]);

  const filteredChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = allChannels.filter((c) => {
      if (libraryMode === 'fav' && !favSet.has(c.uid)) return false;
      if (libraryMode === 'recent' && !recentSet.has(c.uid)) return false;
      if (libraryMode === 'hd' && !c.is_hd) return false;
      if (libraryMode === 'drm' && !c.has_drm) return false;
      if (libraryMode === 'hls' && c.type !== 'hls') return false;
      if (hdOnly && !c.is_hd) return false;
      if (activeGroup !== 'all' && c.group.toLowerCase() !== activeGroup.toLowerCase()) {
        return false;
      }
      if (q) {
        if (
          !c.name.toLowerCase().includes(q) &&
          !c.id.toLowerCase().includes(q) &&
          !c.group.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });

    if (libraryMode === 'recent' && sortMode === 'default') {
      list.sort((a, b) => recentUids.indexOf(a.uid) - recentUids.indexOf(b.uid));
    } else if (sortMode === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else if (sortMode === 'hd') {
      list.sort((a, b) => Number(b.is_hd) - Number(a.is_hd) || a.name.localeCompare(b.name));
    } else if (sortMode === 'viewers') {
      list.sort(
        (a, b) =>
          (viewerCounts[b.id] ?? 0) - (viewerCounts[a.id] ?? 0) || a.name.localeCompare(b.name),
      );
    } else if (sortMode === 'id') {
      list.sort(
        (a, b) => (parseInt(a.id, 10) || 999999) - (parseInt(b.id, 10) || 999999),
      );
    }

    return list;
  }, [allChannels, libraryMode, favSet, recentSet, recentUids, hdOnly, activeGroup, searchQuery, sortMode, viewerCounts]);

  useEffect(() => {
    setRenderedCount(BATCH_SIZE);
  }, [libraryMode, activeGroup, hdOnly, searchQuery, sortMode]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setRenderedCount((c) => Math.min(filteredChannels.length, c + BATCH_SIZE));
        }
      },
      { rootMargin: '400px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [filteredChannels.length]);

  // Press '/' anywhere to focus channel search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (activeChannel) return;
      const tag = document.activeElement?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '/' && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [activeChannel]);

  const handleZap = useCallback(
    (delta: number) => {
      const pool = filteredChannels.length ? filteredChannels : allChannels;
      if (!pool.length) return;
      const idx = activeChannel
        ? pool.findIndex((c) => c.uid === activeChannel.uid)
        : -1;
      const next = pool[idx === -1 ? 0 : (idx + delta + pool.length) % pool.length];
      if (next) handlePlayChannel(next);
    },
    [activeChannel, allChannels, filteredChannels, handlePlayChannel],
  );

  const visibleChannels = filteredChannels.slice(0, renderedCount);

  const continueChannels = useMemo(() => {
    if (!recentUids.length || !allChannels.length) return [];
    const byUid = new Map(allChannels.map((c) => [c.uid, c]));
    const out: ChannelItem[] = [];
    for (const uid of recentUids) {
      const ch = byUid.get(uid);
      if (ch) out.push(ch);
      if (out.length >= CONTINUE_LIMIT) break;
    }
    return out;
  }, [recentUids, allChannels]);

  const trendingChannels = useMemo(() => {
    const top = topWatched(viewerCounts, TRENDING_LIMIT);
    if (!top.length || !allChannels.length) return [];
    const byId = new Map<string, ChannelItem>();
    for (const c of allChannels) if (!byId.has(c.id)) byId.set(c.id, c);
    const out: { channel: ChannelItem; viewers: number }[] = [];
    for (const [id, viewers] of top) {
      const channel = byId.get(id);
      if (channel) out.push({ channel, viewers });
    }
    return out;
  }, [viewerCounts, allChannels]);

  const playRandomChannel = () => {
    const pool = filteredChannels.length ? filteredChannels : allChannels;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (!pick) {
      toast.error('No channels to pick from');
      return;
    }
    handlePlayChannel(pick);
    toast.success(`Playing ${pick.name}`);
  };

  const clearHistory = () => {
    setRecentUids([]);
    try {
      localStorage.removeItem('plugxjio_ts_recent');
    } catch {
      /* ignore */
    }
    toast.info('Watch history cleared');
  };

  const viewTitles: Record<LibraryMode, string> = {
    all: 'All Channels',
    fav: 'Favorite Channels',
    recent: 'Recently Watched',
    hd: 'HD & 4K Channels',
    drm: 'ClearKey DASH Channels',
    hls: 'HLS / Direct Channels',
  };
  const viewHeading =
    viewTitles[libraryMode] + (activeGroup !== 'all' ? ` \u2022 ${activeGroup}` : '');

  const downloadM3u = async () => {
    const params = new URLSearchParams();
    if (activeGroup !== 'all') params.set('group', activeGroup);
    if (hdOnly || libraryMode === 'hd') params.set('hd', '1');
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    try {
      const blob = await fetchPlaylist(params);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'plugxjio.m3u';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success('Downloading M3U playlist...');
    } catch {
      toast.error('Could not download playlist. Please check your sign-in.');
    }
  };

  return (
    <div className="plugx-bg-grid min-h-screen bg-[#03030a] text-[#e2e5ff]">
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-[340] bg-black/70 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* STICKY HEADER */}
      <header className="sticky top-0 z-30 w-full border-b border-[#1a1a34] bg-[#03030ae6] backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1680px] items-center justify-between gap-3 px-4">
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#1a1a34] bg-[#0c0c1b] text-[#e2e5ff] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#ff2244] via-[#b50d34] to-[#00ddff] text-white shadow-[0_0_20px_rgba(255,34,68,0.35)]">
              <Tv className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="bg-gradient-to-r from-white to-[#00ddff] bg-clip-text text-lg font-black tracking-tight text-transparent">
                  PlugxJio Web
                </span>
                <span className="rounded-md border border-[#ff22444d] bg-[#ff224418] px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#ff4b68]">
                  TSX Edition
                </span>
              </div>
              <span className="hidden text-[9.5px] font-bold uppercase tracking-[1.4px] text-[#7b7eb8] sm:block">
                CLEARKEY DASH &bull; HLS &bull; INDIAN IP CDN PROXY ENGINE
              </span>
            </div>
          </div>

          <div className="relative flex max-w-md flex-1 items-center">
            <Search className="pointer-events-none absolute left-3.5 h-3.5 w-3.5 text-[#7b7eb8]" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search channels, ID or language..."
              className="h-10 w-full rounded-xl border border-[#1a1a34] bg-[#0c0c1b] pl-9 pr-14 text-[13px] text-white outline-none transition-colors focus:border-[#00ddff] focus:ring-2 focus:ring-[#00ddff1f]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-8 p-1 text-[#7b7eb8] hover:text-[#ff4b68]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <span className="pointer-events-none absolute right-2.5 hidden rounded border border-[#272748] bg-[#121226] px-1.5 py-0.5 font-mono text-[10px] text-[#7b7eb8] sm:inline">
              /
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void signOut()}
              className="rounded-xl border border-border px-3 py-2 text-xs font-bold">
              Sign out
            </button>
            <div className="hidden items-center gap-2 rounded-full border border-[#00ff8844] bg-[#00ff8814] px-3 py-1.5 text-xs font-bold text-[#00ff88] md:flex">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#00ff88] shadow-[0_0_8px_#00ff88]" />
              <span>
                {isLoading
                  ? 'Syncing...'
                  : `${allChannels.length} Ch \u2022 ${data?.source === 'live' ? 'Live' : `Cached (${data?.cache_age ?? 0}s)`}`}
              </span>
            </div>

            <a
              href={TELEGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Join our Telegram"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#29a9eb66] bg-[#29a9eb24] px-3 py-2 text-xs font-bold text-[#6fd0ff] transition-colors hover:border-[#29a9eb] hover:bg-[#29a9eb] hover:text-white"
            >
              <Send className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Join Telegram</span>
            </a>

            <button
              type="button"
              onClick={() => {
                setRelayDraft(relayUrl);
                setRelayModalOpen(true);
              }}
              title="Configure Indian / PHP Proxy Relay (for jiotvmblive on Cloudflare Workers)"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                relayUrl
                  ? 'border-[#00ff884d] bg-[#00ff8814] text-[#00ff88]'
                  : 'border-[#1a1a34] bg-[#0c0c1b] text-[#e2e5ff] hover:border-[#00ddff] hover:text-[#00ddff]'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{relayUrl ? 'Relay On' : 'Relay'}</span>
            </button>

            <button
              type="button"
              onClick={forceSyncApi}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#1a1a34] bg-[#0c0c1b] px-3 py-2 text-xs font-bold text-[#e2e5ff] transition-colors hover:border-[#00ddff] hover:text-[#00ddff]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingForce ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync API</span>
            </button>

            <button
              type="button"
              onClick={downloadM3u}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#ff22444d] bg-[#ff224418] px-3 py-2 text-xs font-bold text-white transition-colors hover:border-[#ff2244] hover:bg-[#ff224433]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">M3U</span>
            </button>
          </div>
        </div>
        <div className="h-0.5 w-full bg-gradient-to-r from-transparent via-[#ff2244] to-transparent opacity-60" />
      </header>

      <div className="mx-auto flex max-w-[1680px]">
        {/* SIDEBAR */}
        <aside
          className={`fixed bottom-0 left-0 top-16 z-[350] flex w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r border-[#1a1a34] bg-[#070712e8] px-2.5 py-3.5 backdrop-blur-xl transition-transform duration-200 lg:sticky lg:h-[calc(100vh-66px)] lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <a
            href={TELEGRAM_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="mb-2 flex items-center gap-3 rounded-2xl border border-[#29a9eb66] bg-gradient-to-br from-[#29a9eb33] to-[#0c0c1b] px-3 py-3 transition-colors hover:border-[#29a9eb]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#29a9eb] text-white shadow-[0_0_16px_rgba(41,169,235,0.45)]">
              <Send className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-extrabold text-white">
                Join our Telegram
              </span>
              <span className="block truncate text-[11px] font-semibold text-[#7b7eb8]">
                Updates &amp; new channels
              </span>
            </span>
          </a>

          <div className="px-2.5 pb-1 pt-1 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#464875]">
            Library
          </div>
          {(
            [
              ['all', 'All Channels', allChannels.length, Tv],
              ['fav', 'Favorites', favorites.length, Star],
              ['recent', 'Recently Watched', recentUids.length, History],
              ['hd', 'HD Channels', stats.hd, Film],
              ['drm', 'ClearKey DASH', stats.drm, Lock],
              ['hls', 'HLS / Direct', stats.hls, Radio],
            ] as const
          ).map(([mode, label, badge, Icon]) => {
            const on = libraryMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setLibraryMode(mode);
                  setMobileMenuOpen(false);
                }}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors ${
                  on
                    ? 'border-[#00ddff44] bg-gradient-to-r from-[#00ddff1f] to-[#ff22440f] text-white'
                    : 'border-transparent text-[#7b7eb8] hover:bg-[#0c0c1b] hover:text-[#e2e5ff]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${on ? 'text-[#00ddff]' : ''}`} />
                  <span className="truncate">{label}</span>
                </span>
                <span
                  className={`rounded-lg border px-1.5 py-0.5 font-mono text-[11px] ${
                    on
                      ? 'border-[#00ddff44] text-[#00ddff]'
                      : 'border-[#1a1a34] bg-[#121226] text-[#7b7eb8]'
                  }`}
                >
                  {badge}
                </span>
              </button>
            );
          })}

          <div className="mt-2 px-2.5 pb-1 pt-2 text-[10px] font-extrabold uppercase tracking-[1.5px] text-[#464875]">
            Categories ({Object.keys(groupsMap).length})
          </div>
          <div className="flex flex-col gap-0.5">
            {Object.entries(groupsMap).map(([grp, count]) => {
              const on = activeGroup.toLowerCase() === grp.toLowerCase();
              return (
                <button
                  key={grp}
                  type="button"
                  onClick={() => {
                    setActiveGroup(grp);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors ${
                    on
                      ? 'border-[#00ddff44] bg-[#00ddff18] text-white'
                      : 'border-transparent text-[#7b7eb8] hover:bg-[#0c0c1b] hover:text-[#e2e5ff]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Folder className={`h-3.5 w-3.5 shrink-0 ${on ? 'text-[#00ddff]' : ''}`} />
                    <span className="truncate">{grp}</span>
                  </span>
                  <span className="rounded-lg border border-[#1a1a34] bg-[#121226] px-1.5 py-0.5 font-mono text-[11px] text-[#7b7eb8]">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* MAIN CONTENT */}
        <main className="min-w-0 flex-1 px-4 pb-12 pt-5 sm:px-6">
          {/* STATS GRID */}
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard
              icon={Tv}
              label="Total Channels"
              value={stats.total.toLocaleString()}
              accentClass="border-[#00ddff44] bg-[#00ddff18] text-[#00ddff]"
            />
            <StatCard
              icon={KeyRound}
              label="ClearKey DRM"
              value={stats.drm.toLocaleString()}
              accentClass="border-[#bb88ff44] bg-[#bb88ff18] text-[#bb88ff]"
            />
            <StatCard
              icon={Waves}
              label="HLS Live"
              value={stats.hls.toLocaleString()}
              accentClass="border-[#00ff8844] bg-[#00ff8818] text-[#00ff88]"
            />
            <StatCard
              icon={Film}
              label="HD Streams"
              value={stats.hd.toLocaleString()}
              accentClass="border-[#ff22444d] bg-[#ff224418] text-[#ff4b68]"
            />
          </div>

          {/* TOOLBAR */}
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#1a1a34] bg-[#0c0c1bd4] px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-base font-extrabold text-white">{viewHeading}</h1>
              <span className="rounded-full border border-[#00ddff44] bg-[#00ddff18] px-2.5 py-0.5 font-mono text-xs text-[#00ddff]">
                {filteredChannels.length} channels
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={playRandomChannel}
                title="Play a random channel"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#00ddff44] bg-[#00ddff18] px-3 py-1.5 text-xs font-bold text-[#00ddff] transition-colors hover:border-[#00ddff] hover:text-white"
              >
                <Shuffle className="h-3.5 w-3.5" />
                Surprise Me
              </button>

              <button
                type="button"
                onClick={() => setHdOnly((v) => !v)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                  hdOnly
                    ? 'border-[#ff2244] bg-[#ff224418] text-white'
                    : 'border-[#1a1a34] bg-[#121226] text-[#7b7eb8] hover:border-[#00ddff] hover:text-white'
                }`}
              >
                HD Only
              </button>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="rounded-lg border border-[#1a1a34] bg-[#121226] px-2.5 py-1.5 text-xs font-semibold text-[#e2e5ff] outline-none"
              >
                <option value="default">API Order</option>
                <option value="name">Name (A-Z)</option>
                <option value="hd">HD First</option>
                <option value="viewers">Most Watched</option>
                <option value="id">Channel ID</option>
              </select>

              <button
                type="button"
                onClick={() => setListView((v) => !v)}
                title="Toggle Grid / List view"
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors ${
                  listView
                    ? 'border-[#ff2244] bg-[#ff224418] text-white'
                    : 'border-[#1a1a34] bg-[#121226] text-[#7b7eb8] hover:border-[#00ddff] hover:text-white'
                }`}
              >
                {listView ? <ListIcon className="h-4 w-4" /> : <LayoutGrid className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {/* TRENDING NOW */}
          <section className="mb-3.5 rounded-2xl border border-[#ff22444d] bg-gradient-to-r from-[#ff224414] to-[#0c0c1bd4] px-3.5 py-3">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Flame className="h-3.5 w-3.5 text-[#ff4b68]" />
                Trending Now
              </h2>
              <div className="flex items-center gap-2 font-mono text-[11px] font-bold">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00ff8844] bg-[#00ff8814] px-2.5 py-1 text-[#00ff88]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#00ff88]" />
                  {live.online} online
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#ff224455] bg-[#ff224418] px-2.5 py-1 text-[#ff4b68]">
                  <Eye className="h-3 w-3" />
                  {live.watching} watching
                </span>
              </div>
            </div>
            {trendingChannels.length === 0 ? (
              <p className="text-xs text-[#7b7eb8]">
                Nobody is watching right now. Start a channel and it shows up here live.
              </p>
            ) : (
              <div className="flex gap-2 overflow-x-auto pb-1">
                {trendingChannels.map(({ channel: ch, viewers }, i) => (
                  <button
                    key={ch.uid}
                    type="button"
                    onClick={() => handlePlayChannel(ch)}
                    title={ch.name}
                    className="flex w-[210px] shrink-0 items-center gap-2.5 rounded-xl border border-[#1a1a34] bg-[#090914] px-2.5 py-2 text-left transition-colors hover:border-[#ff2244]"
                  >
                    <span className="w-5 shrink-0 text-center font-mono text-sm font-black text-[#ff4b68]">
                      {i + 1}
                    </span>
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#272748] bg-[#0d0d1d] p-1">
                      {ch.logo ? (
                        <img
                          src={ch.logo}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-[11px] font-black text-[#00ddff]">
                          {ch.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-extrabold text-white">
                        {ch.name}
                      </span>
                      <span className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10.5px] font-bold text-[#ff4b68]">
                        <Eye className="h-3 w-3" />
                        {viewers} watching
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* CONTINUE WATCHING */}
          {continueChannels.length > 0 && libraryMode !== 'recent' && (
            <section className="mb-3.5 rounded-2xl border border-[#1a1a34] bg-[#0c0c1bd4] px-3.5 py-3">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-white">
                  <History className="h-3.5 w-3.5 text-[#00ddff]" />
                  Continue Watching
                </h2>
                <button
                  type="button"
                  onClick={clearHistory}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#1a1a34] bg-[#121226] px-2.5 py-1 text-[11px] font-bold text-[#7b7eb8] transition-colors hover:border-[#ff2244] hover:text-white"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear history
                </button>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {continueChannels.map((ch) => (
                  <button
                    key={ch.uid}
                    type="button"
                    onClick={() => handlePlayChannel(ch)}
                    title={ch.name}
                    className="flex w-[92px] shrink-0 flex-col items-center gap-1.5 rounded-xl border border-[#1a1a34] bg-[#090914] px-2 py-2.5 transition-colors hover:border-[#00ddff]"
                  >
                    <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg border border-[#272748] bg-[#0d0d1d] p-1">
                      {ch.logo ? (
                        <img
                          src={ch.logo}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      ) : (
                        <span className="font-mono text-[11px] font-black text-[#00ddff]">
                          {ch.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span className="w-full truncate text-center text-[11px] font-bold text-[#e2e5ff]">
                      {ch.name}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* GROUP CHIPS */}
          <div className="mb-3.5 flex gap-1.5 overflow-x-auto pb-2">
            <button
              type="button"
              onClick={() => setActiveGroup('all')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                activeGroup === 'all'
                  ? 'border-[#00ddff] bg-[#00ddff18] text-[#00ddff]'
                  : 'border-[#1a1a34] bg-[#0c0c1b] text-[#7b7eb8] hover:text-white'
              }`}
            >
              All Groups <span className="font-mono text-[10.5px] opacity-80">{allChannels.length}</span>
            </button>
            {Object.entries(groupsMap).map(([grp, count]) => {
              const on = activeGroup.toLowerCase() === grp.toLowerCase();
              return (
                <button
                  key={grp}
                  type="button"
                  onClick={() => setActiveGroup(grp)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors ${
                    on
                      ? 'border-[#00ddff] bg-[#00ddff18] text-[#00ddff]'
                      : 'border-[#1a1a34] bg-[#0c0c1b] text-[#7b7eb8] hover:text-white'
                  }`}
                >
                  {grp} <span className="font-mono text-[10.5px] opacity-80">{count}</span>
                </button>
              );
            })}
          </div>

          {/* CHANNELS GRID */}
          {isLoading ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#272748] bg-[#070712] py-16 text-[#7b7eb8]">
              <div className="mb-3 h-10 w-10 animate-spin rounded-full border-3 border-[#ff224426] border-t-[#ff2244]" />
              Syncing live channels from API...
            </div>
          ) : !filteredChannels.length ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#272748] bg-[#070712] py-16 text-sm text-[#7b7eb8]">
              No matching channels found.
            </div>
          ) : (
            <div
              className={`grid gap-3 ${
                listView
                  ? 'grid-cols-1'
                  : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
              }`}
            >
              {visibleChannels.map((ch) => (
                <ChannelCard
                  key={ch.uid}
                  channel={ch}
                  isFavorite={favSet.has(ch.uid)}
                  isPlaying={activeChannel?.uid === ch.uid}
                  viewers={viewerCounts[ch.id] ?? 0}
                  listView={listView}
                  onPlay={handlePlayChannel}
                  onToggleFav={toggleFavorite}
                  onOpenInfo={setInfoChannel}
                />
              ))}
            </div>
          )}

          <div ref={sentinelRef} className="pt-5 text-center text-xs text-[#7b7eb8]">
            {filteredChannels.length > 0 &&
              (renderedCount < filteredChannels.length
                ? `Showing ${visibleChannels.length} of ${filteredChannels.length} channels \u2014 scroll for more`
                : `All ${filteredChannels.length} channels loaded`)}
          </div>
        </main>
      </div>

      {/* STREAM INFO MODAL */}
      <StreamInfoModal
        channel={infoChannel}
        onClose={() => setInfoChannel(null)}
        onPlay={handlePlayChannel}
      />

      {/* RELAY SETTINGS MODAL */}
      {relayModalOpen && (
        <div
          className="fixed inset-0 z-[10050] flex items-center justify-center bg-[#020208cc] p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setRelayModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-2xl border border-[#272748] bg-[#070712] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-[#1a1a34] pb-3">
              <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
                <Server className="h-4 w-4 text-[#00ddff]" /> Indian Proxy Relay Settings
              </h3>
              <button
                type="button"
                onClick={() => setRelayModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1a1a34] bg-[#0c0c1b] text-[#e2e5ff] hover:border-[#00ddff]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-[#7b7eb8]">
              Jio&apos;s <code className="text-[#00ddff]">jiotvmblive.cdn.jio.com</code> returns{' '}
              <strong className="text-[#ff4b68]">HTTP 450</strong> to Cloudflare Worker edge IPs
              (while <code className="text-[#00ff88]">jiotvpllive</code> &amp;{' '}
              <code className="text-[#00ff88]">nw18live</code> play directly). To stream MBLive
              channels through Lovable, enter your PHP/Node relay endpoint (e.g.{' '}
              <code className="text-[#e2e5ff]">https://your-host/api.php?action=proxy</code>) or
              set <code className="text-[#e2e5ff]">INDIAN_PROXY_URL</code> in project secrets.
            </p>
            <input
              type="url"
              value={relayDraft}
              onChange={(e) => setRelayDraft(e.target.value)}
              placeholder="https://premiumplugx.com/.../api.php?action=proxy"
              className="mb-4 w-full rounded-xl border border-[#1a1a34] bg-[#0c0c1b] px-3 py-2.5 font-mono text-xs text-white outline-none focus:border-[#00ddff]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRelayDraft('');
                  setRelayUrl('');
                  try {
                    localStorage.removeItem('plugxjio_relay_url');
                  } catch {
                    /* ignore */
                  }
                  setRelayModalOpen(false);
                  toast.info('Cleared custom relay');
                }}
                className="rounded-xl border border-[#1a1a34] bg-[#0c0c1b] px-3.5 py-2 text-xs font-bold text-[#e2e5ff] hover:border-[#ff2244]"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleaned = relayDraft.trim();
                  setRelayUrl(cleaned);
                  try {
                    if (cleaned) localStorage.setItem('plugxjio_relay_url', cleaned);
                    else localStorage.removeItem('plugxjio_relay_url');
                  } catch {
                    /* ignore */
                  }
                  setRelayModalOpen(false);
                  toast.success(cleaned ? 'Custom relay saved!' : 'Custom relay cleared');
                }}
                className="rounded-xl bg-[#00ddff] px-4 py-2 text-xs font-extrabold text-[#03030a] hover:opacity-90"
              >
                Save Relay
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UNIFIED SHAKA PLAYER */}
      <ShakaPlayerOverlay
        channel={activeChannel}
        channelsPool={filteredChannels.length ? filteredChannels : allChannels}
        isFavorite={activeChannel ? favSet.has(activeChannel.uid) : false}
        viewers={activeChannel ? (viewerCounts[activeChannel.id] ?? 0) : 0}
        relayUrl={relayUrl}
        onClose={() => setActiveChannel(null)}
        onSelectChannel={handlePlayChannel}
        onZap={handleZap}
        onToggleFavorite={toggleFavorite}
        onOpenInfo={setInfoChannel}
        onOpenRelaySettings={() => {
          setRelayDraft(relayUrl);
          setRelayModalOpen(true);
        }}
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  accentClass,
}: {
  icon: typeof Tv;
  label: string;
  value: string;
  accentClass: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[#1a1a34] bg-[#0c0c1bd8] px-4 py-3.5">
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${accentClass}`}
      >
        <Icon className="h-4.5 w-4.5" />
      </div>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-[#7b7eb8]">
          {label}
        </div>
        <div className="mt-0.5 font-mono text-xl font-black leading-tight text-white">{value}</div>
      </div>
    </div>
  );
}
