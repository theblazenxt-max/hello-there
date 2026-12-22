import { createFileRoute } from '@tanstack/react-router';
import { retiredChannelsEndpoint } from '@/lib/api-security';

export const Route = createFileRoute('/api/channels')({
  server: { handlers: {
    GET: retiredChannelsEndpoint,
    POST: retiredChannelsEndpoint,
    PUT: retiredChannelsEndpoint,
    PATCH: retiredChannelsEndpoint,
    DELETE: retiredChannelsEndpoint,
    HEAD: retiredChannelsEndpoint,
    OPTIONS: retiredChannelsEndpoint,
  } },
});