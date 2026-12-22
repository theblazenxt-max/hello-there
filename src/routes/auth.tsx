import { useEffect, useState } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { Chrome, Radio, ShieldCheck } from 'lucide-react';
import { LovableMark } from '@lovable.dev/cloud-auth-js/react';
import { Button } from '@/components/ui/button';
import { lovable } from '@/integrations/lovable/index';
import { supabase } from '@/integrations/supabase/client';
import { consumePostAuthPath, sanitizePostAuthPath, savePostAuthPath } from '@/lib/auth-navigation';

type Provider = 'google' | 'lovable';

export const Route = createFileRoute('/auth')({
  validateSearch: (search: Record<string, unknown>): { redirect: string } => ({
    redirect: sanitizePostAuthPath(search['redirect']),
  }),
  head: () => ({
    meta: [
      { title: 'Sign In — PlugxJio Web' },
      {
        name: 'description',
        content: 'Sign in securely to access your PlugxJio live TV channels and playlists.',
      },
      { property: 'og:title', content: 'Sign In — PlugxJio Web' },
      {
        property: 'og:description',
        content: 'Sign in securely to access your PlugxJio live TV channels and playlists.',
      },
      { property: 'og:type', content: 'website' },
      { name: 'twitter:card', content: 'summary' },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { redirect } = Route.useSearch();
  const [pending, setPending] = useState<Provider | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active && data.session) {
        void navigate({ to: sanitizePostAuthPath(redirect), replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, [navigate, redirect]);

  const finishSignIn = async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setError('Sign-in could not be confirmed. Please try again.');
      return;
    }
    const destination = consumePostAuthPath() || sanitizePostAuthPath(redirect);
    await navigate({ to: destination, replace: true });
  };

  const signIn = async (provider: Provider) => {
    setPending(provider);
    setError('');
    savePostAuthPath(redirect);

    try {
      const result = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: `${window.location.origin}/auth/callback`,
      });
      if (result.error) {
        setError('Sign-in was not completed. Please try again.');
        return;
      }
      if (!result.redirected) await finishSignIn();
    } catch {
      setError('Sign-in is unavailable right now. Please try again.');
    } finally {
      setPending(null);
    }
  };

  return (
    <main className="plugx-bg-grid flex min-h-screen items-center justify-center bg-background px-4 py-10 text-foreground">
      <section className="w-full max-w-md rounded-3xl border border-border bg-card p-7 shadow-2xl sm:p-9">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <Radio className="h-7 w-7" />
          </div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.24em] text-primary">PlugxJio Web</p>
          <h1 className="text-2xl font-extrabold tracking-tight">Your TV, protected</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Sign in to watch live channels and download your playlists.
          </p>
        </div>

        <div className="space-y-3">
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 w-full"
            disabled={pending !== null}
            onClick={() => void signIn('google')}
          >
            <Chrome className="h-[18px] w-[18px]" />
            {pending === 'google' ? 'Connecting…' : 'Continue with Google'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            className="h-12 w-full"
            disabled={pending !== null}
            onClick={() => void signIn('lovable')}
          >
            <LovableMark className="h-[18px] w-[18px]" />
            {pending === 'lovable' ? 'Connecting…' : 'Continue with Lovable'}
          </Button>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="mt-7 flex items-start gap-2.5 rounded-xl bg-muted p-3 text-xs leading-5 text-muted-foreground">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <p>Your channel feed and playlist downloads now require a valid sign-in session.</p>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">
          <Link to="/" className="underline underline-offset-4 hover:text-foreground">
            Back to PlugxJio
          </Link>
        </p>
      </section>
    </main>
  );
}
