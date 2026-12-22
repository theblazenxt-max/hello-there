import { Copy, Play, X } from 'lucide-react';
import { toast } from 'sonner';
import type { ChannelItem } from '@/types/tv';

interface StreamInfoModalProps {
  channel: ChannelItem | null;
  onClose: () => void;
  onPlay: (ch: ChannelItem) => void;
}

function copyField(val: string, label: string) {
  if (!val || val === '--') {
    toast.error('Nothing to copy');
    return;
  }
  void navigator.clipboard.writeText(val).then(() => toast.success(`${label} copied!`));
}

export function StreamInfoModal({ channel, onClose, onPlay }: StreamInfoModalProps) {
  if (!channel) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const proxyParams = new URLSearchParams({ u: channel.mpd_url });
  if (channel.cookie) proxyParams.set('cookie', channel.cookie);
  if (channel.user_agent && channel.user_agent !== 'Premium Plugx' && channel.user_agent !== '@shoebbro') {
    proxyParams.set('ua', channel.user_agent);
  }
  const proxiedUrl = `${origin}/api/public/proxy?${proxyParams.toString()}`;

  let m3uBlock = `#EXTINF:-1 tvg-id="${channel.id}" tvg-logo="${channel.logo}" group-title="${channel.group}",${channel.name}\n`;
  if (channel.type === 'dash') {
    m3uBlock += '#KODIPROP:inputstream.adaptive.manifest_type=mpd\n';
  }
  if (channel.clearkey) {
    m3uBlock += `#KODIPROP:inputstream.adaptive.license_type=clearkey\n#KODIPROP:inputstream.adaptive.license_key=${channel.clearkey}\n`;
  }
  if (channel.user_agent) {
    m3uBlock += `#EXTVLCOPT:http-user-agent=${channel.user_agent}\n`;
  }
  m3uBlock += channel.mpd_url + (channel.cookie ? `|Cookie=${channel.cookie}` : '');

  return (
    <div
      className="fixed inset-0 z-[4000] flex items-center justify-center bg-[#020208cc] p-4 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#272748] bg-[#070712] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-[#1a1a34] pb-3.5">
          <div className="flex min-w-0 items-center gap-3">
            {channel.logo && (
              <img
                src={channel.logo}
                alt={channel.name}
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                }}
                className="h-11 w-11 shrink-0 rounded-xl border border-[#272748] bg-[#0d0d1d] object-contain p-1"
              />
            )}
            <div className="min-w-0">
              <h3 className="truncate text-base font-extrabold text-white">{channel.name}</h3>
              <p className="text-xs text-[#7b7eb8]">
                {channel.group} &bull; #{channel.id} &bull; {channel.type.toUpperCase()}
                {channel.host ? ` \u2022 ${channel.host}` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onPlay(channel);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#ff224466] bg-[#ff224424] px-3 py-1.5 text-xs font-extrabold text-white transition-colors hover:bg-[#ff2244]"
            >
              <Play className="h-3.5 w-3.5" fill="currentColor" /> Play
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#1a1a34] bg-[#0c0c1b] text-[#e2e5ff] hover:border-[#00ddff]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-3">
          <FieldRow
            label={`Upstream URL (${channel.type.toUpperCase()})`}
            value={channel.mpd_url}
            colorClass="text-[#00ddff]"
            onCopy={() => copyField(channel.mpd_url, 'Stream URL')}
          />
          <FieldRow
            label="Protected proxy link (requires app sign-in; direct access blocked)"
            value={proxiedUrl}
            colorClass="text-[#00ddff]"
            onCopy={() => copyField(proxiedUrl, 'Proxy URL')}
          />
          <FieldRow
            label={`ClearKey (${channel.drm_count} pair${channel.drm_count === 1 ? '' : 's'})`}
            value={channel.clearkey || '-- None (Free / HLS) --'}
            colorClass="text-[#00ff88]"
            onCopy={() => copyField(channel.clearkey, 'ClearKey')}
          />
          <FieldRow
            label="Cookie Header"
            value={channel.cookie || '-- None --'}
            colorClass="text-[#ffcc44]"
            onCopy={() => copyField(channel.cookie, 'Cookie')}
          />
          <FieldRow
            label="Kodi / IPTV M3U Block"
            value={m3uBlock}
            colorClass="text-[#bb88ff] whitespace-pre-wrap"
            onCopy={() => copyField(m3uBlock, 'M3U Block')}
          />
        </div>
      </div>
    </div>
  );
}

function FieldRow({
  label,
  value,
  colorClass,
  onCopy,
}: {
  label: string;
  value: string;
  colorClass: string;
  onCopy: () => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px] font-extrabold uppercase tracking-wider text-[#7b7eb8]">
        <span>{label}</span>
        <button
          type="button"
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded border border-[#272748] bg-[#121226] px-2 py-0.5 text-[11px] font-bold text-[#e2e5ff] hover:border-[#00ddff] hover:text-[#00ddff]"
        >
          <Copy className="h-3 w-3" /> Copy
        </button>
      </div>
      <div
        className={`max-h-28 overflow-y-auto break-all rounded-xl border border-[#1a1a34] bg-[#0c0c1b] px-3 py-2.5 font-mono text-[11.5px] ${colorClass}`}
      >
        {value}
      </div>
    </div>
  );
}
