export const privateApiHeaders = {
  'Cache-Control': 'no-store, private',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Authorization, Cookie, Sec-Fetch-Site, Origin',
};

export function retiredChannelsEndpoint(): Response {
  return Response.json({ ok: false, err: 'This endpoint is permanently disabled.' }, {
    status: 410,
    headers: privateApiHeaders,
  });
}

export function channelRequestRefusal(request: Request): Response | null {
  const site = request.headers.get('sec-fetch-site');
  const origin = request.headers.get('origin');
  if ((site && site !== 'same-origin') ||
      (origin && origin !== new URL(request.url).origin) ||
      request.headers.get('sec-fetch-mode') === 'navigate') {
    return Response.json({ ok: false, err: 'Direct and cross-site access is not allowed.' }, {
      status: 403, headers: privateApiHeaders,
    });
  }
  return null;
}