import { createFileRoute } from '@tanstack/react-router';
import { getChannelsPayload } from '@/lib/channels-service';

export const Route = createFileRoute('/api/channels')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const u = new URL(request.url);
        const force = u.searchParams.get('refresh') === '1';
        const data = await getChannelsPayload(force);
        return new Response(JSON.stringify(data), {
          status: data.ok ? 200 : 502,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          },
        });
      },
    },
  },
});
