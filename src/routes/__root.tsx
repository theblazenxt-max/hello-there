import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import { Toaster } from '@/components/ui/sonner';
import { supabase } from '@/integrations/supabase/client';

import appCss from '../styles.css?url';
import { reportLovableError } from '../lib/lovable-error-reporting';

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#03030a] px-4 text-[#e2e5ff]">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-[#ff2244]">404</h1>
        <h2 className="mt-4 text-xl font-semibold">Page not found</h2>
        <p className="mt-2 text-sm text-[#7b7eb8]">
          The page you&apos;re looking for doesn&apos;t exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-lg bg-[#00ddff] px-4 py-2 text-sm font-bold text-[#03030a] transition-opacity hover:opacity-90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: 'tanstack_root_error_component' });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#03030a] px-4 text-[#e2e5ff]">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight">This page didn&apos;t load</h1>
        <p className="mt-2 text-sm text-[#7b7eb8]">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-lg bg-[#00ddff] px-4 py-2 text-sm font-bold text-[#03030a] transition-opacity hover:opacity-90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-lg border border-[#272748] bg-[#0c0c1b] px-4 py-2 text-sm font-medium text-[#e2e5ff] hover:border-[#00ddff]"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      {
        name: 'viewport',
        content: 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no',
      },
      { name: 'referrer', content: 'no-referrer' },
      { title: 'PlugxJio Web — Live TV Control Center' },
      {
        name: 'description',
        content:
          'Powerful TypeScript Live TV Portal with Shaka ClearKey DASH/HLS Player and Indian CDN Geo-Proxy Engine.',
      },
      { property: 'og:title', content: 'PlugxJio Web — Live TV Control Center' },
      {
        property: 'og:description',
        content:
          'Powerful TypeScript Live TV Portal with Shaka ClearKey DASH/HLS Player and Indian CDN Geo-Proxy Engine.',
      },
      { property: 'og:type', content: 'website' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      {
        rel: 'stylesheet',
        href: 'https://cdnjs.cloudflare.com/ajax/libs/shaka-player/4.16.3/controls.css',
      },
      { rel: 'icon', href: '/favicon.ico', type: 'image/x-icon' },
    ],
    scripts: [
      {
        src: 'https://cdnjs.cloudflare.com/ajax/libs/mux.js/7.0.3/mux.min.js',
        defer: true,
      },
      {
        src: 'https://cdnjs.cloudflare.com/ajax/libs/shaka-player/4.16.3/shaka-player.ui.js',
        defer: true,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body className="min-h-screen bg-[#03030a] text-[#e2e5ff] antialiased">
        {children}
        <Toaster position="bottom-center" richColors />
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (!['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) return;
      if (event === 'SIGNED_OUT') {
        void queryClient.cancelQueries().then(() => queryClient.clear());
      } else {
        void queryClient.invalidateQueries();
      }
      void router.invalidate();
    });
    return () => subscription.unsubscribe();
  }, [queryClient, router]);
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}
