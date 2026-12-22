import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const getChannelsFeed = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { force?: boolean }) => ({ force: input?.force === true }))
  .handler(async ({ data }) => {
    const { getChannelsPayload } = await import('./channels-service');
    return getChannelsPayload(data.force);
  });
