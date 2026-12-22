import { useEffect, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { LoaderCircle, Radio } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { consumePostAuthPath } from '@/lib/auth-navigation';

export const Route = createFileRoute('/auth/callback')({
  head: () => ({
    meta: [
      { title: 'Completing Sign In — PlugxJio Web' },
      { name: 'description', content: 'Securely completing your PlugxJio Web sign-in.' },
      { property: 'og:title', content: 'Completing Sign In — PlugxJio Web' },
      { property: 'og:description', content: 'Securely completing your PlugxJio Web sign-in.' },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
      { name: 'robots', content: 'noindex, nofollow' },
    ],
  }),
  component: AuthCallbackPage,
});

function AuthCallbackPage() {
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;

    const complete = async () => {
      for (let attempt = 0; attempt < 10 && active; attempt++) {
        const { data } = await supabase.auth.getSession();
        if (data.session) {
          const destination = consumePostAuthPath();
          await navigate({ to: destination, replace: true });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      if (active) setFailed(true);
    };

    void complete();
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <main className="plugx-bg-grid flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <section className="w-full max-w-sm rounded-3xl border border-border bg-card p-8 text-center shadow-2xl">
        <Radio className="mx-auto mb-5 h-9 w-9 text-primary" />
        {failed ? (
          <>
            <h1 className="text-xl font-bold">We couldn’t confirm sign-in</h1>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              Return to the sign-in page and try again.
            </p>
            <Link
              to="/auth"
              search={{ redirect: '/' }}
              className="mt-6 inline-flex rounded-md bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground"
            >
              Try again
            </Link>
          </>
        ) : (
          <>
            <LoaderCircle className="mx-auto mb-4 h-6 w-6 animate-spin text-primary" />
            <h1 className="text-xl font-bold">Completing your sign-in…</h1>
            <p className="mt-3 text-sm text-muted-foreground">Your channels will open in a moment.</p>
          </>
        )}
      </section>
    </main>
  );
}
