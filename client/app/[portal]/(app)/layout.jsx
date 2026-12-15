'use client';

import { InfoTip } from '@/components/info-tip';
import { usePortalRouter } from '@/components/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { BuddyProvider } from '@/components/buddy';
import { Clock } from '@/components/clock';
import { ChangePassword } from '@/components/change-password';
import { BrandLoader } from '@/components/brand/loader';
import { SectionMark } from '@/components/section-mark';
import { ThemeToggle } from '@/components/theme-toggle';
import { MeetingReminders } from '@/components/meeting-reminders';
import { Reminders } from '@/components/reminders';
import { Loading } from '@/components/shared';
import { Sidebar } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { api, setScreenUser } from '@/lib/api';
import { AuthContext } from '@/lib/auth';
import { loadCore, loadProjectExtras } from '@/lib/todos';
import { portalOf, stripPortal } from '@/lib/portal';
import { WorkspaceContext } from '@/lib/workspace';
import { cn } from '@/lib/utils';

// Moving between pages reuses data this fresh instead of loading it again.
const CORE_FRESH_MS = 20_000;
const EXTRAS_FRESH_MS = 90_000;

/** Buddy is only for people who may schedule meetings. */
const BuddyWrap = ({ enabled, children }) =>
  enabled ? <BuddyProvider>{children}</BuddyProvider> : children;

export default function AppLayout({ children }) {
  const router = usePortalRouter();
  const fullPath = usePathname();
  const pathname = stripPortal(fullPath);
  const portal = portalOf(fullPath);
  const [user, setUser] = useState(null);
  const [core, setCore] = useState(null);
  const [extras, setExtras] = useState(null);
  const loadedAt = useRef({ core: 0, extras: 0 });
  const [error, setError] = useState('');
  // The path on which the phone menu was opened; navigating closes it.
  const [menuPath, setMenuPath] = useState(null);
  const menuOpen = menuPath === pathname;

  // The server enforces access; this only sends signed-out visitors to sign in.
  useEffect(() => {
    api('/auth/me')
      .then((data) => {
        setScreenUser(data.user.id);
        setUser(data.user);
      })
      .catch((err) => {
        // 403 here means this account belongs in the other section.
        if ([401, 403].includes(err.status)) router.replace('/login');
        else setError('Cannot reach the server. Is it running?');
      });
  }, [router]);

  // Coming back to this tab: if someone else signed in meanwhile, start again.
  useEffect(() => {
    if (!user) return undefined;
    const check = () => {
      if (document.hidden) return;
      api('/auth/me')
        .then((data) => {
          if (data.user.id !== user.id) window.location.assign(`/${portal}`);
        })
        .catch((err) => {
          if (err.status === 401) router.replace('/login');
        });
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [user, router, portal]);

  /** `force` after a change; otherwise only what has gone stale is loaded. */
  const refresh = useCallback(
    async (force = true) => {
      if (!user || user.mustChangePassword) return;
      const now = Date.now();
      const stale = (key, age) => force || now - loadedAt.current[key] > age;
      if (!stale('core', CORE_FRESH_MS) && !stale('extras', EXTRAS_FRESH_MS)) return;
      const needExtras = stale('extras', EXTRAS_FRESH_MS);
      loadedAt.current.core = now;
      if (needExtras) loadedAt.current.extras = now;
      try {
        const data = await loadCore();
        setCore(data);
        setError('');
        // The screen is already showing; fill in project details afterwards.
        if (needExtras) setExtras(await loadProjectExtras(data.projects, user));
      } catch (err) {
        loadedAt.current = { core: 0, extras: 0 };
        setError(err.message);
      }
    },
    [user],
  );

  useEffect(() => {
    refresh(false);
  }, [refresh, pathname]);
  // After any change, and once a minute while the tab is visible.
  useEffect(() => {
    let timer;
    const changed = () => {
      clearTimeout(timer);
      timer = setTimeout(() => refresh(true), 250);
    };
    window.addEventListener('data-changed', changed);
    const every = setInterval(() => !document.hidden && refresh(false), 60_000);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('data-changed', changed);
      clearInterval(every);
    };
  }, [refresh]);

  if (user?.mustChangePassword) {
    return (
      <main className="relative grid min-h-dvh place-items-center p-6">
        <ThemeToggle className="absolute top-4 right-5" />
        <div className="w-full max-w-md space-y-5 rounded-3xl bg-surface p-8 ring-1 ring-edge backdrop-blur-xl">
          <LogoMark className="size-12" />
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
            Choose your own password
            <InfoTip>
              You signed in with a temporary password. Choose one that only you know.
              Until then nothing else opens.
            </InfoTip>
          </h1>
          <ChangePassword
            currentLabel="Temporary password"
            onDone={() => window.location.assign(`/${portal}`)}
          />
          <Button
            variant="link"
            className="px-0"
            onClick={() =>
              api('/auth/logout', { method: 'POST' }).then(() => router.replace('/login'))
            }
          >
            Sign out
          </Button>
        </div>
      </main>
    );
  }

  if (!user || !core) {
    if (error) {
      return (
        <main className="mx-auto max-w-3xl p-8">
          <Loading error={error} />
        </main>
      );
    }
    return (
      <BrandLoader message={user ? 'Loading your workspace' : 'Checking your sign-in'} />
    );
  }

  // A project channel fills the whole area and scrolls its own parts.
  // Project setup and a single piece of work do the same.
  const isChannel =
    pathname === '/new' ||
    /^\/projects\/[^/]+$/.test(pathname) ||
    /^\/work\/(?!new$)[^/]+$/.test(pathname);

  return (
    <AuthContext.Provider value={{ user }}>
      <WorkspaceContext.Provider
        value={{
          ...core,
          todos: extras?.todos ?? [],
          tasks: extras?.tasks ?? [],
          extrasReady: Boolean(extras),
          error,
          refresh,
        }}
      >
        <Reminders />
        <MeetingReminders />
        <BuddyWrap enabled={user.globalRole === 'admin' || Boolean(user.canAssignWork)}>
          <div className="backdrop relative flex h-dvh overflow-hidden">
            <div
              className={cn(
                'fixed inset-y-0 left-0 z-40 w-[280px] shrink-0 md:static md:block',
                menuOpen ? 'block' : 'hidden',
              )}
            >
              <Sidebar />
            </div>
            {menuOpen && (
              <button
                type="button"
                aria-label="Close menu"
                className="fixed inset-0 z-30 bg-black/70 backdrop-blur-sm md:hidden"
                onClick={() => setMenuPath(null)}
              />
            )}
            <div className="relative flex min-w-0 flex-1 flex-col">
              {/* A slim bar that is on every page: menu button on phones, theme switch always. */}
              <div className="relative flex h-14 shrink-0 items-center gap-3 border-b border-line bg-sidebar/70 px-[24px] backdrop-blur-xl">
                <Button
                  variant="outline"
                  size="sm"
                  className="md:hidden"
                  onClick={() => setMenuPath(pathname)}
                >
                  <Menu /> Menu
                </Button>
                <LogoMark className="size-7 md:hidden" />
                <Clock />
                <SectionMark admin={portal === 'boss'} className="max-md:hidden" />
                <ThemeToggle className="ml-auto" />
              </div>
              <main key={pathname} className="min-h-0 flex-1 overflow-y-auto">
                {isChannel ? (
                  children
                ) : (
                  <div className="stagger w-full space-y-4 p-[24px]">{children}</div>
                )}
              </main>
            </div>
          </div>
        </BuddyWrap>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>
  );
}
