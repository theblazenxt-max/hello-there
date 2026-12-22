import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { getRequest, setResponseHeader } from '@tanstack/react-start/server';
import { z } from 'zod';

export const getChannelsFeed = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ force: z.boolean().optional() }).parse(input))
  .handler(async ({ data }) => {
    setResponseHeader('Cache-Control', 'no-store, private');
    const { requireChannelApiAuth } = await import('./channel-api-auth.server');
    const refusal = await requireChannelApiAuth(getRequest());
    if (refusal) throw refusal;
    const { getChannelsPayload } = await import('./channels-service');
    return getChannelsPayload(data.force);
  });
