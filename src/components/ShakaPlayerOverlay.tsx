import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Info,
  List,
  Maximize2,
  Minimize2,
  Search,
  Star,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { ShakaPlayerInstance, ShakaUiOverlay } from '@/types/shaka';
import type { ChannelItem, ZoomMode } from '@/types/tv';
import { supabase } from '@/integrations/supabase/client';

interface ShakaPlayerOverlayProps {
  channel: ChannelItem | null;
  channelsPool: ChannelItem[];
  isFavorite: boolean;
  viewers: number;
  relayUrl?: string;
  onClose: () => void;
  onSelectChannel: (ch: ChannelItem) => void;
  onZap: (delta: number) => void;
  onToggleFavorite: (uid: string) => void;
  onOpenInfo: (ch: ChannelItem) => void;
  onOpenRelaySettings?: () => void;
}

/* Hosts that allow browser Origin + Access-Control-Allow-Origin: * + ?__hdnea__ query directly
   (bypasses Cloudflare Worker HTTP 450 geo/ASN blocks on Lovable!). */
const DIRECT_CORS_HOSTS = new Set([
  'jiotvpllive.cdn.jio.com',
  'nw18live.cdn.jio.com',
  'times-live-jio.vgcdn.net',
  'sflex.fun',
  'times-ott-live.akamaized.net',
  'live-dangal.akamaized.net',
  'live-dangal2.akamaized.net',
  'mumt04.tangotv.in',
  'mumt03.tangotv.in',
  'eros-blywdcnm.cdn.runn.tv',
  'eros-entrtnmnt.cdn.runn.tv',
  'cdn.pishow.tv',
]);

function supportsDirectCors(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.protocol !== 'https:') return false;
    return DIRECT_CORS_HOSTS.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const ZOOM_STEPS: Array<{ mode: ZoomMode; label: string; cls: string }> = [
  { mode: 'fit', label: 'FIT', cls: '' },
  { mode: 'fill', label: 'FILL', cls: 'r-fill' },
  { mode: 'cover', label: 'COVER', cls: 'r-cover' },
  { mode: 'zoom', label: 'ZOOM', cls: 'r-zoom' },
];

const BOOST_LEVELS = [100, 200, 300] as const;

function buildClearKeyMap(ckStr: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!ckStr) return map;
  for (const pair of ckStr.split(',')) {
    const parts = pair.split(':');
    if (parts.length !== 2) continue;
    const kid = (parts[0] ?? '').replace(/[^a-fA-F0-9]/g, '').toLowerCase();
    const key = (parts[1] ?? '').replace(/[^a-fA-F0-9]/g, '').toLowerCase();
    if (kid.length === 32 && key.length === 32) {
      map[kid] = key;
    }
  }
  return map;
}

export function ShakaPlayerOverlay({
  channel,
  channelsPool,
  isFavorite,
  viewers,
  relayUrl,
  onClose,
  onSelectChannel,
  onZap,
  onToggleFavorite,
  onOpenInfo,
  onOpenRelaySettings,
}: ShakaPlayerOverlayProps) {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const areaRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const playerRef = useRef<ShakaPlayerInstance | null>(null);
  const uiRef = useRef<ShakaUiOverlay | null>(null);
  const seqRef = useRef(0);
  const initTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const clickToggleTimerRef = useRef<number | null>(null);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });
  const historyPushedRef = useRef(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadText, setLoadText] = useState('Connecting to stream...');
  const [statusText, setStatusText] = useState('');
  const [isIdle, setIsIdle] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomIdx, setZoomIdx] = useState(0);
  const [boostIdx, setBoostIdx] = useState(0);
  const [zapperOpen, setZapperOpen] = useState(false);
  const [zapperQuery, setZapperQuery] = useState('');

  const zapperRef = useRef(zapperOpen);
  zapperRef.current = zapperOpen;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const isIdleRef = useRef(isIdle);
  isIdleRef.current = isIdle;

  const isMenuOpen = useCallback(() => {
    try {
      return Boolean(uiRef.current?.getControls?.()?.anySettingsMenusAreOpen());
    } catch {
      return false;
    }
  }, []);

  const applyIdleState = useCallback(
    (idle: boolean) => {
      const ov = overlayRef.current;
      if (!ov || !channel) return;
      const shakaCtrl = ov.querySelector('.shaka-controls-container');

      if (idle) {
        const v = videoRef.current;
        if (loadingRef.current) return;
        if (v && v.paused) return;
        if (zapperRef.current) return;
        if (isMenuOpen()) {
          if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = window.setTimeout(() => applyIdleState(true), 1200);
          return;
        }
        const pTop = ov.querySelector('.px-player-top');
        const pCtrl = ov.querySelector('.px-player-ctrl');
        if (pTop?.matches(':hover') || pCtrl?.matches(':hover')) {
          if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
          idleTimerRef.current = window.setTimeout(() => applyIdleState(true), 1200);
          return;
        }
        if (ov.contains(document.activeElement) && document.activeElement !== document.body) {
          try {
            (document.activeElement as HTMLElement).blur();
          } catch {
            /* ignore */
          }
        }
        if (shakaCtrl) {
          shakaCtrl.classList.remove('shaka-keyboard-navigation');
          shakaCtrl.removeAttribute('shown');
        }
        setIsIdle(true);
      } else {
        setIsIdle(false);
        if (shakaCtrl) {
          shakaCtrl.setAttribute('shown', 'true');
        }
      }
    },
    [channel, isMenuOpen],
  );

  const wakeUi = useCallback(
    (delayMs = 2800) => {
      applyIdleState(false);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = window.setTimeout(() => applyIdleState(true), delayMs);
    },
    [applyIdleState],
  );

  const destroyShaka = useCallback(() => {
    if (initTimerRef.current) {
      window.clearTimeout(initTimerRef.current);
      initTimerRef.current = null;
    }
    if (stallTimerRef.current) {
      window.clearInterval(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    if (uiRef.current) {
      try {
        void uiRef.current.destroy();
      } catch {
        /* ignore */
      }
      uiRef.current = null;
    }
    if (playerRef.current) {
      try {
        void playerRef.current.destroy();
      } catch {
        /* ignore */
      }
      playerRef.current = null;
    }
    const container = containerRef.current;
    const videoEl = videoRef.current;
    if (container) {
      Array.from(container.children).forEach((el) => {
        if (el !== videoEl) el.remove();
      });
      container.removeAttribute('shaka-controls');
      container.classList.remove('no-cursor');
    }
  }, []);

  const handleClose = useCallback(
    (fromPopState = false) => {
      seqRef.current += 1;
      if (idleTimerRef.current) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      setZapperOpen(false);

      if (document.fullscreenElement || document.webkitFullscreenElement) {
        try {
          if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
          else if (document.webkitExitFullscreen) void document.webkitExitFullscreen();
        } catch {
          /* ignore */
        }
      }
      if (document.pictureInPictureElement && document.exitPictureInPicture) {
        try {
          void document.exitPictureInPicture().catch(() => {});
        } catch {
          /* ignore */
        }
      }

      destroyShaka();
      const v = videoRef.current;
      if (v) {
        try {
          v.pause();
          v.removeAttribute('src');
          v.load();
        } catch {
          /* ignore */
        }
      }

      if (!fromPopState && historyPushedRef.current) {
        historyPushedRef.current = false;
        try {
          window.history.back();
        } catch {
          /* ignore */
        }
      }
      onClose();
    },
    [destroyShaka, onClose],
  );

  const toggleFullscreen = useCallback(() => {
    const ov = overlayRef.current;
    const v = videoRef.current;
    if (!ov) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      if (ov.requestFullscreen) void ov.requestFullscreen().catch(() => {});
      else if (ov.webkitRequestFullscreen) void ov.webkitRequestFullscreen();
      else if (v?.webkitEnterFullscreen) v.webkitEnterFullscreen();
    } else {
      if (document.exitFullscreen) void document.exitFullscreen().catch(() => {});
      else if (document.webkitExitFullscreen) void document.webkitExitFullscreen();
    }
    wakeUi(2800);
  }, [wakeUi]);

  // Mount & load channel into Shaka Player whenever `channel` changes
  useEffect(() => {
    if (!channel) {
      destroyShaka();
      document.body.style.overflow = '';
      return;
    }

    const seq = ++seqRef.current;
    destroyShaka();
    setLoading(true);
    setLoadText(`Connecting to ${channel.name}...`);
    setStatusText('');
    setIsIdle(false);
    document.body.style.overflow = 'hidden';

    if (!historyPushedRef.current) {
      try {
        window.history.pushState({ plugxPlayer: true }, '');
        historyPushedRef.current = true;
      } catch {
        /* ignore */
      }
    }

    wakeUi(3500);

    const startShaka = () => {
      if (seq !== seqRef.current) return;
      const shaka = window.shaka;
      if (!shaka || !shaka.Player) {
        setLoadText('Loading Shaka Player engine...');
        initTimerRef.current = window.setTimeout(startShaka, 200);
        return;
      }

      shaka.polyfill.installAll();
      if (!shaka.Player.isBrowserSupported()) {
        setLoadText('Browser not supported by Shaka Player');
        return;
      }

      const videoEl = videoRef.current;
      const container = containerRef.current;
      if (!videoEl || !container) return;

      destroyShaka();

      const player = new shaka.Player(videoEl);
      const ui = new shaka.ui.Overlay(player, container, videoEl);
      playerRef.current = player;
      uiRef.current = ui;

      ui.configure({
        addBigPlayButton: false,
        doubleClickForFullscreen: false,
        singleClickForPlayAndPause: false,
        fadeDelay: 0,
        controlPanelElements: [
          'play_pause',
          'time_and_duration',
          'spacer',
          'mute',
          'volume',
          'quality',
          'language',
          'picture_in_picture',
          'fullscreen',
        ],
        seekBarColors: {
          base: 'rgba(255, 255, 255, 0.22)',
          buffered: 'rgba(255, 255, 255, 0.42)',
          played: '#ff2244',
        },
        volumeBarColors: {
          base: 'rgba(255, 255, 255, 0.28)',
          level: '#ff2244',
        },
      });

      const clearKeys = buildClearKeyMap(channel.clearkey);
      const cfg: Record<string, unknown> = {
        streaming: {
          lowLatencyMode: false,
          autoLowLatencyMode: false,
          bufferingGoal: 14,
          rebufferingGoal: 2,
          bufferBehind: 10,
          retryParameters: {
            timeout: 25000,
            maxAttempts: 4,
            baseDelay: 900,
            backoffFactor: 2,
            fuzzFactor: 0.4,
          },
          jumpLargeGaps: true,
          smallGapLimit: 0.5,
          stallEnabled: true,
          stallThreshold: 6,
          stallSkip: 0.1,
        },
        manifest: {
          dash: { ignoreMinBufferTime: false, autoCorrectDrift: true },
          hls: { ignoreManifestProgramDateTime: true },
        },
        abr: {
          enabled: true,
          defaultBandwidthEstimate: 3000000,
          switchInterval: 10,
        },
      };
      if (Object.keys(clearKeys).length) {
        cfg['drm'] = { clearKeys };
      }
      player.configure(cfg);

      // Smart Hybrid Transport:
      // 1) CORS-open HTTPS hosts (jiotvpllive, nw18live, times-ott, dangal, etc.) play DIRECTLY
      //    from the browser using ?__hdnea__=... query token (zero datacenter 450 blocks!)
      // 2) Origin-restricted / non-CORS hosts (jiotvmblive, etc.) route through user Custom Relay
      //    if configured, otherwise /api/public/proxy?raw=1 (works on VPS/localhost or INDIAN_PROXY_URL).
      const uaParam =
        channel.user_agent &&
        channel.user_agent !== 'Premium Plugx' &&
        channel.user_agent !== '@shoebbro'
          ? `&ua=${encodeURIComponent(channel.user_agent)}`
          : '';
      const rawCkVal = (channel.cookie || '').replace(/^__hdnea__=/i, '').trim();
      const fullCkStr = rawCkVal ? `__hdnea__=${rawCkVal}` : '';
      const cookieParam = fullCkStr ? `&cookie=${encodeURIComponent(fullCkStr)}` : '';
      const customRelay = (relayUrl || '').trim();

      const net = player.getNetworkingEngine();
      const authorizeProxy = async (request: { headers: Record<string, string> }) => {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error('Sign in again to continue playback.');
        request.headers['Authorization'] = `Bearer ${session.access_token}`;
      };
      net.registerRequestFilter(async (_type, request) => {
        const uri = request.uris[0] ?? '';
        if (!uri) return;
        const parsed = new URL(uri, window.location.origin);
        if (parsed.origin === window.location.origin &&
            ['/api/public/proxy', '/api/proxy'].includes(parsed.pathname)) {
          await authorizeProxy(request);
          return;
        }
        if (customRelay && uri.startsWith(customRelay)) return;
        if (!/^https?:\/\//i.test(uri)) return;

        if (!customRelay && supportsDirectCors(uri)) {
          if (fullCkStr && !uri.includes('__hdnea__=') && !uri.includes('hdnea=')) {
            const sep = uri.includes('?') ? '&' : '?';
            request.uris[0] = `${uri}${sep}${fullCkStr}`;
          }
          return;
        }

        if (customRelay) {
          const sep = customRelay.includes('?') ? '&' : '?';
          request.uris[0] = `${customRelay}${sep}ck=${encodeURIComponent(rawCkVal)}${uaParam}&url=${encodeURIComponent(uri)}`;
        } else {
          request.uris[0] = `/api/public/proxy?raw=1${cookieParam}${uaParam}&u=${encodeURIComponent(uri)}`;
          await authorizeProxy(request);
        }
      });

      net.registerResponseFilter((type, response) => {
        if (type === shaka.net.NetworkingEngine.RequestType.MANIFEST && response?.headers) {
          const finalUrl =
            response.headers['x-proxy-final-url'] ||
            response.headers['x-final-url'] ||
            response.headers['X-Final-URL'] ||
            '';
          if (finalUrl) response.uri = finalUrl;
        }
      });

      let recoveries = 0;
      player.addEventListener('error', (event) => {
        if (seq !== seqRef.current) return;
        const err = event.detail ?? {};
        const httpStatus = Array.isArray(err.data) ? Number(err.data[1]) : 0;
        if (httpStatus === 450) {
          const msg450 =
            'HTTP 450: Jio MBLive CDN blocks Cloudflare Worker IPs. Set an Indian/PHP Relay URL (Relay button) or play PL/HLS channels.';
          setStatusText(msg450);
          setLoadText(msg450);
          toast.error('Cloudflare Worker IP blocked (HTTP 450) on jiotvmblive', {
            action: onOpenRelaySettings
              ? { label: 'Set Relay', onClick: () => onOpenRelaySettings() }
              : undefined,
          });
          wakeUi(6000);
          return;
        }
        setStatusText(`Error [${err.code ?? 'ERR'}]: ${err.message ?? 'Stream error'}`);
        wakeUi(4500);

        if (
          recoveries < 2 &&
          (err.code === 1001 || err.code === 1002 || err.code === 3015 || err.category === 1)
        ) {
          recoveries += 1;
          setLoadText(`Reconnecting stream (${recoveries}/2)...`);
          setLoading(true);
          window.setTimeout(() => {
            if (seq !== seqRef.current || !playerRef.current) return;
            playerRef.current
              .load(channel.mpd_url)
              .then(() => {
                if (seq !== seqRef.current) return;
                void videoEl.play().catch(() => {});
                setLoading(false);
                setStatusText(`Live \u2022 ${channel.name}`);
                wakeUi(2800);
              })
              .catch(() => {
                if (seq !== seqRef.current) return;
                setLoading(false);
                setStatusText(`Stream error [${err.code ?? 'ERR'}]`);
                wakeUi(5000);
              });
          }, 900);
        } else {
          setLoadText(`Playback error [${err.code ?? 'ERR'}]: ${err.message ?? 'Unavailable'}`);
        }
      });

      const keyCount = Object.keys(clearKeys).length;
      setLoadText(
        keyCount
          ? `Decrypting ${channel.name} (${keyCount} ClearKeys)...`
          : `Loading ${channel.name} (${channel.type.toUpperCase()})...`,
      );

      player
        .load(channel.mpd_url)
        .then(() => {
          if (seq !== seqRef.current) return;
          void videoEl.play().catch(() => {
            videoEl.muted = true;
            void videoEl.play().catch(() => {});
          });
          setLoading(false);
          setStatusText(
            `Live \u2022 ${channel.name} \u2022 ${channel.type.toUpperCase()}${keyCount ? ` (${keyCount} Keys)` : ''}`,
          );
          wakeUi(2800);

          window.setTimeout(() => {
            if (seq !== seqRef.current || !playerRef.current) return;
            try {
              const range = playerRef.current.seekRange();
              if (range?.end && Number.isFinite(range.end)) {
                videoEl.currentTime = Math.max(range.start, range.end - 2.5);
              }
            } catch {
              /* ignore */
            }
          }, 450);
        })
        .catch((err: { code?: number; message?: string; data?: unknown[] }) => {
          if (seq !== seqRef.current) return;
          const httpSt = Array.isArray(err?.data) ? Number(err.data[1]) : 0;
          if (httpSt === 450) {
            const msg450 =
              'HTTP 450: Jio MBLive CDN blocks Cloudflare Worker IPs. Set a Custom Indian Relay URL in top bar or play BTS/HLS channels.';
            setLoadText(msg450);
            setStatusText(msg450);
          } else {
            setLoadText(
              `Failed [${err?.code ?? 'ERR'}]: ${err?.message ?? 'Stream unavailable'}`,
            );
            setStatusText(`Error: ${err?.message ?? err?.code ?? 'Failed'}`);
          }
          wakeUi(6000);
        });

      let lastPos = -1;
      let stallCount = 0;
      stallTimerRef.current = window.setInterval(() => {
        if (seq !== seqRef.current || !playerRef.current || videoEl.paused || videoEl.ended) {
          return;
        }
        const pos = videoEl.currentTime;
        if (Math.abs(pos - lastPos) < 0.05) {
          stallCount += 1;
          if (stallCount >= 4) {
            stallCount = 0;
            try {
              const rng = playerRef.current.seekRange();
              if (rng?.end && Number.isFinite(rng.end)) {
                videoEl.currentTime = Math.max(rng.start, rng.end - 2);
              }
            } catch {
              /* ignore */
            }
          }
        } else {
          stallCount = 0;
        }
        lastPos = pos;
      }, 1000);
    };

    initTimerRef.current = window.setTimeout(startShaka, 60);

    return () => {
      seqRef.current += 1;
      destroyShaka();
    };
  }, [channel, destroyShaka, wakeUi]);

  // Global & Fullscreen listeners when player is open
  useEffect(() => {
    if (!channel) return;

    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement || document.webkitFullscreenElement));
      wakeUi(2800);
    };
    const onPopState = () => {
      historyPushedRef.current = false;
      handleClose(true);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') (document.activeElement as HTMLElement).blur();
        return;
      }
      if (e.key === 'Escape') {
        if (zapperRef.current) {
          setZapperOpen(false);
          wakeUi(2500);
          return;
        }
        e.preventDefault();
        handleClose();
        return;
      }
      wakeUi(2800);
      const v = videoRef.current;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if ((e.key === ' ' || e.key === 'k' || e.key === 'K') && v) {
        e.preventDefault();
        if (v.paused) void v.play().catch(() => {});
        else v.pause();
      } else if ((e.key === 'm' || e.key === 'M') && v) {
        e.preventDefault();
        v.muted = !v.muted;
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        setZapperOpen((p) => !p);
      } else if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ']') {
        e.preventDefault();
        onZap(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp' || e.key === '[') {
        e.preventDefault();
        onZap(-1);
      }
    };

    // Capture Shaka's built-in fullscreen icon clicks so #playerOverlay goes fullscreen
    const container = containerRef.current;
    const onContainerClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const fsBtn = target?.closest?.('.shaka-fullscreen-button');
      if (fsBtn) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation?.();
        toggleFullscreen();
      }
    };

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('popstate', onPopState);
    document.addEventListener('keydown', onKeyDown);
    container?.addEventListener('click', onContainerClickCapture, true);

    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('keydown', onKeyDown);
      container?.removeEventListener('click', onContainerClickCapture, true);
    };
  }, [channel, handleClose, onZap, toggleFullscreen, wakeUi]);

  const zapperList = useMemo(() => {
    const q = zapperQuery.trim().toLowerCase();
    return channelsPool
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.group.toLowerCase().includes(q) ||
          c.id.toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [channelsPool, zapperQuery]);

  if (!channel) return null;

  const zoom = ZOOM_STEPS[zoomIdx] ?? { mode: 'fit' as const, label: 'FIT', cls: '' };
  const boostVal = BOOST_LEVELS[boostIdx] ?? 100;

  const cycleBoost = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!audioCtxRef.current) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC();
      const src = ctx.createMediaElementSource(v);
      const gain = ctx.createGain();
      src.connect(gain);
      gain.connect(ctx.destination);
      audioCtxRef.current = ctx;
      gainNodeRef.current = gain;
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
    const nextIdx = (boostIdx + 1) % BOOST_LEVELS.length;
    const nextBoost = BOOST_LEVELS[nextIdx] ?? 100;
    setBoostIdx(nextIdx);
    if (gainNodeRef.current) gainNodeRef.current.gain.value = nextBoost / 100;
    toast.info(`Volume: ${nextBoost}%`);
    wakeUi(2800);
  };

  const snapLiveEdge = () => {
    const v = videoRef.current;
    const p = playerRef.current;
    if (!v || !p) return;
    try {
      const rng = p.seekRange();
      if (rng?.end && Number.isFinite(rng.end)) {
        v.currentTime = Math.max(rng.start, rng.end - 2);
        void v.play().catch(() => {});
        toast.success('Synced to Live Edge');
      }
    } catch {
      /* ignore */
    }
    wakeUi(2800);
  };

  const openNsPlayer = () => {
    const params: string[] = [];
    if (channel.cookie) params.push(`Cookie=${encodeURIComponent(channel.cookie)}`);
    if (channel.clearkey) {
      params.push('drmScheme=clearkey');
      params.push(`drmLicense=${channel.clearkey}`);
    }
    const sep = channel.mpd_url.includes('?') ? '&' : '?';
    const intent = `intent:${channel.mpd_url}${params.length ? sep + params.join('&') : ''}#Intent;action=android.intent.action.VIEW;type=video/*;package=com.genuine.leone;end.`;
    window.location.href = intent;
  };

  return (
    <div
      ref={overlayRef}
      className={`px-player-overlay ${isIdle ? 'ui-idle' : ''}`}
      onMouseMove={(e) => {
        const last = lastPointerRef.current;
        if (Math.abs(e.clientX - last.x) > 3 || Math.abs(e.clientY - last.y) > 3) {
          lastPointerRef.current = { x: e.clientX, y: e.clientY };
          wakeUi(2800);
        }
      }}
      onWheel={() => wakeUi(2800)}
    >
      {/* TOP BAR */}
      <div className="px-player-top">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setZapperOpen((p) => !p);
              wakeUi(3500);
            }}
            title="Channel Switcher (G)"
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#272748] bg-[#101020d8] px-2.5 text-xs font-bold text-white hover:border-[#00ddff] hover:text-[#00ddff]"
          >
            <List className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Channels</span>
          </button>

          <button
            type="button"
            onClick={() => onZap(-1)}
            title="Previous Channel (ArrowLeft)"
            className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[#272748] bg-[#101020d8] text-white hover:border-[#00ddff] hover:text-[#00ddff]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onZap(1)}
            title="Next Channel (ArrowRight)"
            className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[#272748] bg-[#101020d8] text-white hover:border-[#00ddff] hover:text-[#00ddff]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <h3 className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-white sm:text-[15px]">
            <span className="px-live-dot" />
            <span className="truncate">
              {channel.name} &bull; {channel.group}
            </span>
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            title={`${viewers} watching now`}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-[#ff224455] bg-[#ff224424] px-2.5 font-mono text-xs font-bold text-white"
          >
            <Eye className="h-3.5 w-3.5 text-[#ff4b68]" />
            {viewers}
            <span className="hidden sm:inline">watching</span>
          </span>

          <button
            type="button"
            onClick={() => onToggleFavorite(channel.uid)}
            title="Favorite"
            className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[#272748] bg-[#101020d8] text-white hover:border-[#ffcc44]"
          >
            <Star
              className={`h-4 w-4 ${isFavorite ? 'text-[#ffcc44]' : ''}`}
              fill={isFavorite ? 'currentColor' : 'none'}
            />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
            className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-[#272748] bg-[#101020d8] text-white hover:border-[#00ddff] hover:text-[#00ddff]"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => handleClose()}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-[#ff2244e5] px-4 text-xs font-extrabold text-white transition-all hover:bg-[#ff2244] hover:shadow-[0_0_16px_rgba(255,34,68,0.6)]"
          >
            <X className="h-3.5 w-3.5" /> Close
          </button>
        </div>
      </div>

      {/* IN-PLAYER QUICK CHANNEL SWITCHER DRAWER */}
      <div
        className={`absolute bottom-0 left-0 top-0 z-[70] flex w-[310px] max-w-[86vw] flex-col border-r border-[#272748] bg-[#060610f5] backdrop-blur-xl transition-transform duration-200 ${
          zapperOpen ? 'translate-x-0' : '-translate-x-[105%]'
        }`}
      >
        <div className="flex flex-col gap-2.5 border-b border-[#1a1a34] p-3.5">
          <div className="flex items-center justify-between text-sm font-extrabold text-white">
            <span>Quick Channel Switcher</span>
            <button
              type="button"
              onClick={() => setZapperOpen(false)}
              className="rounded border border-[#272748] bg-[#121226] p-1 text-[#e2e5ff] hover:border-[#00ddff]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7b7eb8]" />
            <input
              type="text"
              value={zapperQuery}
              onChange={(e) => setZapperQuery(e.target.value)}
              placeholder="Filter channels..."
              className="w-full rounded-lg border border-[#1a1a34] bg-[#0c0c1b] py-1.5 pl-8 pr-2.5 text-xs text-white outline-none focus:border-[#00ddff]"
            />
          </div>
        </div>

        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          {zapperList.map((c) => {
            const on = c.uid === channel.uid;
            return (
              <button
                key={c.uid}
                type="button"
                onClick={() => onSelectChannel(c)}
                className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  on
                    ? 'border-[#ff224455] bg-[#ff22441c]'
                    : 'border-transparent hover:bg-[#0c0c1b]'
                }`}
              >
                {c.logo && (
                  <img
                    src={c.logo}
                    alt={c.name}
                    loading="lazy"
                    className="h-7 w-7 shrink-0 rounded bg-[#0d0d1d] object-contain"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-white">{c.name}</div>
                  <div className="text-[10.5px] text-[#7b7eb8]">
                    {c.group}
                    {c.is_hd ? ' \u2022 HD' : ''}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* VIDEO PLAYER AREA */}
      <div
        ref={areaRef}
        className="px-player-area relative h-full min-h-0 w-full flex-1 overflow-hidden bg-black"
        onPointerUp={(e) => {
          if (e.button && e.button !== 0) return;
          const target = e.target as HTMLElement | null;
          if (zapperOpen && !target?.closest('.z-\\[70\\]')) {
            setZapperOpen(false);
            return;
          }
          if (
            target?.closest(
              'button, input, a, .px-player-top, .px-player-ctrl, .shaka-bottom-controls, .shaka-overflow-menu, .shaka-settings-menu',
            )
          ) {
            wakeUi(3000);
            return;
          }
          const wasIdle = isIdleRef.current;
          if (e.pointerType === 'touch') {
            if (wasIdle) wakeUi(3500);
            else applyIdleState(true);
          } else if (wasIdle) {
            wakeUi(2800);
          } else if (!loading) {
            window.clearTimeout(clickToggleTimerRef.current ?? undefined);
            clickToggleTimerRef.current = window.setTimeout(() => {
              const v = videoRef.current;
              if (!v) return;
              if (v.paused) void v.play().catch(() => {});
              else v.pause();
              wakeUi(2800);
            }, 210);
          }
        }}
        onDoubleClick={(e) => {
          window.clearTimeout(clickToggleTimerRef.current ?? undefined);
          const target = e.target as HTMLElement | null;
          if (
            target?.closest(
              'button, input, a, .px-player-top, .px-player-ctrl, .shaka-bottom-controls, .shaka-overflow-menu, .shaka-settings-menu',
            )
          ) {
            return;
          }
          e.preventDefault();
          toggleFullscreen();
        }}
      >
        <div
          ref={containerRef}
          className="shaka-video-container absolute inset-0 h-full w-full bg-black"
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            crossOrigin="anonymous"
            onPause={() => applyIdleState(false)}
            onPlay={() => wakeUi(2800)}
            className={`h-full w-full bg-black object-contain ${zoom.cls}`}
          />
        </div>

        {loading && (
          <div className="absolute inset-0 z-25 flex flex-col items-center justify-center gap-3.5 bg-black/85 px-4">
            <div className="h-11 w-11 animate-spin rounded-full border-3 border-[#ff224426] border-t-[#ff2244]" />
            <p className="text-center font-mono text-xs text-[#e2e5ff]">{loadText}</p>
          </div>
        )}

        {/* FLOATING RIGHT CONTROLS */}
        <div className="px-player-ctrl">
          <button
            type="button"
            onClick={snapLiveEdge}
            className="inline-flex items-center gap-1 rounded-lg border border-[#272748] bg-[#0a0a16d4] px-3 py-1.5 text-[11px] font-extrabold text-[#e2e5ff] backdrop-blur-md hover:border-[#ff2244] hover:text-white"
          >
            <Zap className="h-3 w-3 text-[#ff4b68]" /> LIVE
          </button>

          <button
            type="button"
            onClick={() => {
              setZoomIdx((i) => (i + 1) % ZOOM_STEPS.length);
              wakeUi(2800);
            }}
            className="rounded-lg border border-[#272748] bg-[#0a0a16d4] px-3 py-1.5 text-[11px] font-extrabold text-[#e2e5ff] backdrop-blur-md hover:border-[#ff2244] hover:text-white"
          >
            {zoom.label}
          </button>

          <button
            type="button"
            onClick={cycleBoost}
            className="inline-flex items-center gap-1 rounded-lg border border-[#272748] bg-[#0a0a16d4] px-3 py-1.5 text-[11px] font-extrabold text-[#e2e5ff] backdrop-blur-md hover:border-[#ff2244] hover:text-white"
          >
            <Volume2 className="h-3 w-3" /> {boostVal}%
          </button>

          <button
            type="button"
            onClick={() => onOpenInfo(channel)}
            className="inline-flex items-center gap-1 rounded-lg border border-[#272748] bg-[#0a0a16d4] px-3 py-1.5 text-[11px] font-extrabold text-[#e2e5ff] backdrop-blur-md hover:border-[#ff2244] hover:text-white"
          >
            <Info className="h-3 w-3" /> INFO
          </button>

          <button
            type="button"
            onClick={openNsPlayer}
            className="inline-flex items-center gap-1 rounded-lg border border-[#272748] bg-[#0a0a16d4] px-3 py-1.5 text-[11px] font-extrabold text-[#e2e5ff] backdrop-blur-md hover:border-[#ff2244] hover:text-white"
          >
            <ExternalLink className="h-3 w-3" /> NS Player
          </button>
        </div>
      </div>

      {statusText && <div className="px-player-status">{statusText}</div>}
    </div>
  );
}
