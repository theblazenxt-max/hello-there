import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import {
  EMPTY_LIVE_VIEWERS,
  tallyViewers,
  type LiveViewersState,
  type ViewerPresence,
} from '@/lib/live-viewers';

const ROOM = 'plugx-live-viewers';

/** Shares which channel this tab is playing and returns live viewer counts for all channels. */
export function useLiveViewers(watchingId: string | null): LiveViewersState {
  const [state, setState] = useState<LiveViewersState>(EMPTY_LIVE_VIEWERS);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const readyRef = useRef(false);
  const watchingRef = useRef(watchingId);

  useEffect(() => {
    const key = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const channel = supabase.channel(ROOM, { config: { presence: { key } } });
    channelRef.current = channel;

    channel
      .on('presence', { event: 'sync' }, () => {
        setState(tallyViewers(channel.presenceState<ViewerPresence>()));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          readyRef.current = true;
          void channel.track({ ch: watchingRef.current });
        } else {
          readyRef.current = false;
        }
      });

    return () => {
      readyRef.current = false;
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    watchingRef.current = watchingId;
    if (readyRef.current && channelRef.current) {
      void channelRef.current.track({ ch: watchingId });
    }
  }, [watchingId]);

  return state;
}
