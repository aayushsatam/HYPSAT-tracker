'use client';

import { ErrorNote } from '@/components/shared';
import { checkForm } from '@/lib/validate';
import { useEffect, useId, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Briefcase,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  UserRound,
} from 'lucide-react';
import { BrandLoader } from '@/components/brand/loader';
import { ThemeToggle } from '@/components/theme-toggle';
import { PlaneScene } from '@/components/auth/plane-scene';
import { Logo, LogoMark } from '@/components/brand/logo';
import { api } from '@/lib/api';
import { PORTALS } from '@/lib/portal';
import { cn } from '@/lib/utils';

// Set only by `npm run demo`.
const DEMO_PASSWORD = process.env.NEXT_PUBLIC_DEMO_PASSWORD;
const DEMO_EMAIL = { boss: 'boss@demo.test', employee: 'member@demo.test' };

const ROLES = [
  { key: 'boss', icon: Briefcase },
  { key: 'employee', icon: UserRound },
];
const REMEMBER = 'tracker-last-section';
const isPortal = (value) => Object.hasOwn(PORTALS, value ?? '');

function Input({ icon: Icon, trailing, className, ...props }) {
  const id = useId();
  return (
    <label htmlFor={id} className="group relative block">
      <Icon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-brand-4/80 transition-colors group-focus-within:text-brand-5" />
      <input
        id={id}
        {...props}
        className={cn(
          'h-[52px] w-full rounded-2xl border border-edge bg-surface-input pr-12 pl-12 text-base text-foreground transition outline-none',
          'hover:border-edge placeholder:text-brand-6',
          'focus:border-brand-4/70 focus:bg-surface-2 focus:ring-4 focus:ring-brand-3/15',
          className,
        )}
      />
      {trailing}
    </label>
  );
}

export function AuthPage() {
  const router = useRouter();
  const params = useSearchParams();
  const asParam = params.get('as');
  const [portal, setPortal] = useState(isPortal(asParam) ? asParam : 'boss');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);

  // Come back to the section the person used last time.
  useEffect(() => {
    if (isPortal(asParam)) return;
    const last = localStorage.getItem(REMEMBER);
    if (isPortal(last)) setPortal(last);
  }, [asParam]);

  function choose(key) {
    setPortal(key);
    setError('');
    localStorage.setItem(REMEMBER, key);
  }

  async function signIn(body) {
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', body, portal });
      localStorage.setItem(REMEMBER, portal);
      // A short branded moment, then straight into the app, which shows the same
      // loader until its data arrives. So it feels like one continuous animation.
      setLeaving(true);
      await new Promise((resolve) => setTimeout(resolve, 650));
      router.replace(`/${portal}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  const submit = (event) => {
    event.preventDefault();
    if (!checkForm(event.currentTarget)) return;
    signIn(Object.fromEntries(new FormData(event.currentTarget)));
  };

  const index = ROLES.findIndex((r) => r.key === portal);

  return (
    <main className="backdrop relative h-dvh w-full overflow-hidden text-foreground">
      {leaving && <BrandLoader overlay message="Signing you in" />}
      <ThemeToggle className="absolute top-4 right-5 z-20" />
      {/* Background: plain, with a faint dot grid. */}
      <div className="pointer-events-none absolute inset-0">
        <div
          className="absolute inset-0 opacity-[0.12]"
          style={{
            backgroundImage: 'radial-gradient(var(--dots) 1px, transparent 1px)',
            backgroundSize: '30px 30px',
            maskImage: 'radial-gradient(65% 65% at 35% 50%, black, transparent)',
          }}
        />
      </div>

      {/* One continuous picture: the plane's smoke spreads over the right side. */}
      <div className="pointer-events-none absolute inset-0 hidden lg:block">
        <PlaneScene className="h-full w-full" />
      </div>

      <div className="relative grid h-full w-full grid-cols-1 lg:grid-cols-[1.25fr_1fr]">
        {/* Left: brand and artwork */}
        <section className="hidden min-h-0 flex-col px-8 pt-7 pb-10 lg:flex">
          <Logo markClassName="size-11" nameClassName="text-xl text-white" />

          <h2
            className="font-heading mt-[clamp(0.75rem,3vh,2rem)] text-white text-[clamp(1.9rem,4.4vh,2.9rem)] leading-[1.08] font-bold tracking-tight"
            style={{ animation: 'rise-in 0.8s ease-out both' }}
          >
            Assign it. Sign it.
            <br />
            <span className="text-[#cdeedb]">Deliver it.</span>
          </h2>

        </section>

        {/* Right: the card */}
        <section className="flex items-center justify-center px-5 py-4 sm:px-10">
          <div
            className="w-full max-w-[460px] rounded-[30px] bg-edge p-px shadow-xl shadow-black/5"
            style={{ animation: 'rise-in 0.7s ease-out both' }}
          >
            <div className="relative overflow-hidden rounded-[29px] bg-surface px-7 py-[clamp(1.25rem,3.6vh,2.5rem)] backdrop-blur-2xl sm:px-9">
              <div className="relative flex flex-col items-center text-center">
                <span className="mb-2 flex items-center gap-2 lg:hidden">
                  <LogoMark className="size-10" />
                  <span className="text-lg font-semibold">Travoinspire Project Tracker</span>
                </span>
                <h1 className="text-[clamp(1.9rem,4.4vh,2.5rem)] font-bold tracking-tight">
                  Welcome back
                </h1>
                <p className="mt-1.5 text-base text-brand-6">Sign in to continue</p>
              </div>

              {/* Section selector */}
              <div
                role="tablist"
                aria-label="Section"
                className="relative mt-[clamp(0.9rem,2.6vh,1.6rem)] grid grid-cols-2 rounded-2xl border border-edge bg-surface-2 p-1"
              >
                <span
                  className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-ocean-cyan transition-transform duration-300 ease-out"
                  style={{ transform: `translateX(${index * 100}%)` }}
                />
                {ROLES.map(({ key, icon: Icon }) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={portal === key}
                    onClick={() => choose(key)}
                    className={cn(
                      'relative z-10 flex h-12 items-center justify-center gap-2 rounded-xl text-base font-semibold transition-colors',
                      portal === key
                        ? 'text-primary-foreground'
                        : 'text-brand-6 hover:text-foreground',
                    )}
                  >
                    <Icon className="size-[18px]" />
                    {PORTALS[key].name}
                  </button>
                ))}
              </div>

              <form
                key={portal}
                onSubmit={submit}
                noValidate
                className="relative mt-[clamp(1rem,3vh,1.75rem)] space-y-4"
              >
                <Input
                  icon={Mail}
                  name="email"
                  type="email"
                  placeholder="Email"
                  autoComplete="email"
                  required
                />
                <Input
                  icon={Lock}
                  name="password"
                  type={show ? 'text' : 'password'}
                  placeholder="Password"
                  autoComplete="current-password"
                  required
                  trailing={
                    <button
                      type="button"
                      onClick={() => setShow((v) => !v)}
                      aria-label={show ? 'Hide password' : 'Show password'}
                      className="absolute top-1/2 right-3 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-brand-6 transition hover:bg-hover hover:text-foreground"
                    >
                      {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                    </button>
                  }
                />

                <ErrorNote error={error} />

                <button
                  type="submit"
                  disabled={busy}
                  className="group relative flex h-[52px] w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-ocean-cyan text-base font-semibold text-primary-foreground transition hover:bg-ocean-hover active:scale-[0.99] disabled:opacity-70"
                >
                  {busy ? (
                    <Loader2 className="size-5 animate-spin" />
                  ) : (
                    <>
                      Sign in
                      <ArrowRight className="size-5 transition-transform group-hover:translate-x-0.5" />
                    </>
                  )}
                </button>
              </form>

              {DEMO_PASSWORD && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    signIn({ email: DEMO_EMAIL[portal], password: DEMO_PASSWORD })
                  }
                  className="relative mt-3 h-12 w-full rounded-2xl border border-edge bg-hover text-[15px] font-medium text-foreground transition hover:border-brand-4/50 hover:bg-brand-3/10 disabled:opacity-60"
                >
                  Use the sample {PORTALS[portal].name.toLowerCase()}
                </button>
              )}
            </div>
          </div>
        </section>
      </div>

      <p className="pointer-events-none absolute right-0 bottom-3 left-1/2 hidden text-center text-xs text-brand-6 lg:block">
        Travoinspire Project Tracker © 2026
      </p>
    </main>
  );
}
