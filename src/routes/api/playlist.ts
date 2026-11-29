import { createFileRoute } from '@tanstack/react-router';
import { buildM3uText, getChannelsPayload } from '@/lib/channels-service';

export const Route = createFileRoute('/api/playlist')({
  server: {
    handlers: {
      GET: async ({ request }: { request: Request }) => {
        const u = new URL(request.url);
        const group = u.searchParams.get('group') ?? '';
        const hdOnly = u.searchParams.get('hd') === '1';
        const q = u.searchParams.get('q') ?? '';

        const res = await getChannelsPayload(false);
        if (!res.ok) {
          return new Response('# Error fetching channels\n', {
            status: 502,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }

        const parts = ['plugxjio'];
        if (group && group.toLowerCase() !== 'all') {
          parts.push(group.replace(/[^a-zA-Z0-9_-]+/g, '_'));
        }
        if (hdOnly) parts.push('HD');

        const m3u = buildM3uText(res.channels, { group, hdOnly, q });
        return new Response(m3u, {
          status: 200,
          headers: {
            'Content-Type': 'audio/x-mpegurl; charset=utf-8',
            'Content-Disposition': `attachment; filename="${parts.join('_')}.m3u"`,
            'Cache-Control': 'no-store',
          },
        });
      },
    },
  },
});
