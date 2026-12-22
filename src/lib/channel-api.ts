import { supabase } from '@/integrations/supabase/client';
import { getChannelsFeed } from '@/lib/channels.functions';
import type { ChannelsApiResponse } from '@/types/tv';

async function authorizedChannelFetch(path: string): Promise<Response> {
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();

  if (error || !session?.access_token) {
    throw new Error('Please sign in again to access channels.');
  }

  return fetch(path, {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      'X-Plugx-Client': 'web',
    },
  });
}

export async function fetchChannelsFeed(force = false): Promise<ChannelsApiResponse> {
  return getChannelsFeed({ data: { force } });
}

export async function fetchPlaylist(params: URLSearchParams): Promise<Blob> {
  const response = await authorizedChannelFetch(`/api/playlist?${params.toString()}`);
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    throw new Error('Could not download the playlist right now.');
  }
  return response.blob();
}
