import { memo, useState } from 'react';
import { Eye, Info, Play, Star } from 'lucide-react';
import type { ChannelItem } from '@/types/tv';

interface ChannelCardProps {
  channel: ChannelItem;
  isFavorite: boolean;
  isPlaying: boolean;
  viewers: number;
  listView?: boolean;
  onPlay: (ch: ChannelItem) => void;
  onToggleFav: (uid: string) => void;
  onOpenInfo: (ch: ChannelItem) => void;
}

export const ChannelCard = memo(function ChannelCard({
  channel,
  isFavorite,
  isPlaying,
  viewers,
  onPlay,
  onToggleFav,
  onOpenInfo,
}: ChannelCardProps) {
  const [imgErr, setImgErr] = useState(false);
  const initials = (channel.name || 'TV').slice(0, 2).toUpperCase();

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onPlay(channel)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay(channel);
        }
      }}
      className={`group flex cursor-pointer items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-3 transition-all duration-150 ${
        isPlaying
          ? 'border-[#ff2244] bg-gradient-to-b from-[#170c18] to-[#0a0915] shadow-[0_0_0_1px_rgba(255,34,68,0.35),0_8px_24px_rgba(255,34,68,0.18)]'
          : 'border-[#1a1a34] bg-gradient-to-b from-[#0e0e1ef2] to-[#090914f2] hover:-translate-y-0.5 hover:border-[#00ddff] hover:shadow-[0_8px_24px_rgba(0,221,255,0.12)]'
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#272748] bg-[#0d0d1d] p-1">
          {channel.logo && !imgErr ? (
            <img
              src={channel.logo}
              alt={channel.name}
              loading="lazy"
              onError={() => setImgErr(true)}
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="font-mono text-xs font-black text-[#00ddff]">{initials}</span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-extrabold text-white" title={channel.name}>
            {channel.name}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className="max-w-[115px] truncate rounded border border-[#1a1a34] bg-[#121226] px-1.5 py-0.5 text-[10px] font-bold text-[#7b7eb8]"
              title={channel.group}
            >
              {channel.group}
            </span>
            {channel.is_hd && (
              <span className="rounded border border-[#ff224455] bg-[#ff224418] px-1.5 py-0.5 text-[10px] font-extrabold text-[#ff4b68]">
                HD
              </span>
            )}
            {channel.has_drm ? (
              <span className="rounded border border-[#bb88ff44] bg-[#bb88ff18] px-1.5 py-0.5 text-[10px] font-extrabold text-[#bb88ff]">
                DRM
              </span>
            ) : channel.type === 'hls' ? (
              <span className="rounded border border-[#00ff8844] bg-[#00ff8818] px-1.5 py-0.5 text-[10px] font-extrabold text-[#00ff88]">
                HLS
              </span>
            ) : null}
            <span className="font-mono text-[10px] text-[#464875]">#{channel.id}</span>
            {viewers > 0 && (
              <span
                className="inline-flex items-center gap-1 rounded border border-[#ff224455] bg-[#ff224418] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#ff4b68]"
                title={`${viewers} watching now`}
              >
                <Eye className="h-3 w-3" />
                {viewers}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          title="Favorite"
          onClick={() => onToggleFav(channel.uid)}
          className={`flex h-7 w-7 items-center justify-center rounded-lg border transition-colors ${
            isFavorite
              ? 'border-[#ffcc4455] bg-[#ffcc4418] text-[#ffcc44]'
              : 'border-[#1a1a34] bg-[#0c0c1b] text-[#7b7eb8] hover:border-[#00ddff] hover:text-[#00ddff]'
          }`}
        >
          <Star className="h-3.5 w-3.5" fill={isFavorite ? 'currentColor' : 'none'} />
        </button>

        <button
          type="button"
          title="Stream Details"
          onClick={() => onOpenInfo(channel)}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#1a1a34] bg-[#0c0c1b] text-[#7b7eb8] transition-colors hover:border-[#00ddff] hover:text-[#00ddff]"
        >
          <Info className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Play Channel"
          onClick={() => onPlay(channel)}
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#ff224455] bg-[#ff224424] text-[#ff4b68] transition-colors hover:bg-[#ff2244] hover:text-white"
        >
          <Play className="h-3.5 w-3.5" fill="currentColor" />
        </button>
      </div>
    </div>
  );
});
