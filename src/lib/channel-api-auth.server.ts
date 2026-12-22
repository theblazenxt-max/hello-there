import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

const PRIVATE_HEADERS = {
  'Cache-Control': 'no-store, private',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Authorization, Cookie, Sec-Fetch-Site',
};

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }

    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function authError(status: 401 | 403 | 500, message: string): Response {
  return Response.json(
    { ok: false, err: message },
    {
      status,
      headers: {
        ...PRIVATE_HEADERS,
        ...(status === 401 ? { 'WWW-Authenticate': 'Bearer realm="plugxjio"' } : {}),
      },
    },
  );
}

/**
 * Server-side guard for every endpoint that returns channel credentials.
 * UI route guards alone do not protect API routes.
 */
export async function requireChannelApiAuth(request: Request): Promise<Response | null> {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin') {
    return authError(403, 'Cross-site access is not allowed');
  }

  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    return authError(401, 'Sign in required');
  }

  const token = authorization.slice(7).trim();
  if (!token || token.split('.').length !== 3) {
    return authError(401, 'A valid sign-in session is required');
  }

  const supabaseUrl = process.env['SUPABASE_URL'];
  const publishableKey = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!supabaseUrl || !publishableKey) {
    console.error('[channel-api-auth] Lovable Cloud auth environment is unavailable');
    return authError(500, 'Authentication is temporarily unavailable');
  }

  const supabase = createClient<Database>(supabaseUrl, publishableKey, {
    global: {
      fetch: createSupabaseFetch(publishableKey),
      headers: { Authorization: `Bearer ${token}` },
    },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims.sub) {
    return authError(401, 'Your session is invalid or has expired');
  }

  return null;
}

export const channelApiPrivateHeaders = PRIVATE_HEADERS;
