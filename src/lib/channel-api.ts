import { supabase } from '@/integrations/supabase/client';
import { getChannelsFeed } from '@/lib/channels.functions';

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
  const response = await authorizedChannelFetch(force ? '/api/channels?refresh=1' : '/api/channels');
  const payload = (await response.json().catch(() => null)) as ChannelsApiResponse | null;

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Your session has expired. Please sign in again.');
    }
    throw new Error(payload?.err ?? 'The channel service is unavailable right now.');
  }

  if (!payload) throw new Error('The channel service returned an invalid response.');
  return payload;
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
