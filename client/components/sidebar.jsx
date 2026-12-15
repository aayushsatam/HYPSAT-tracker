'use client';

import { useState } from 'react';
import Link, { usePortalRouter } from '@/components/link';
import { usePathname } from 'next/navigation';
import {
  Award,
  Bell,
  BellRing,
  CalendarClock,
  Briefcase,
  CircleHelp,
  Hash,
  ListChecks,
  LogOut,
  Phone,
  Plus,
  Settings,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { isSoon } from '@/components/meeting-card';
import { useAction } from '@/components/shared';
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace';
import { teamName } from '@/lib/labels';
import { cn } from '@/lib/utils';
import { stripPortal } from '@/lib/portal';
import { myAction } from '@/lib/work';
import { Logo } from '@/components/brand/logo';

function Item({ href, icon: Icon, label, count, active, muted, hint }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'group relative flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-[15px] font-medium text-brand-6 transition-colors hover:bg-surface-3 hover:text-foreground',
        active && 'bg-ocean-cyan/10 text-foreground ring-1 ring-ocean-cyan/25 ring-inset',
        muted && !active && 'text-brand-6',
      )}
    >
      {active && (
        <span className="absolute top-1/2 left-0 h-4 w-0.75 -translate-y-1/2 rounded-r-full bg-ocean-cyan" />
      )}
      <Icon
        className={cn(
          'size-4 shrink-0 transition-colors',
          active ? 'text-brand-5' : 'text-brand-6 group-hover:text-brand-5',
        )}
      />
      <span className="truncate">{label}</span>
      {hint && <span className="ml-auto text-xs text-brand-6">{hint}</span>}
      {count > 0 && (
        <span
          className="ml-auto grid min-w-5 place-items-center rounded-full bg-ocean-cyan px-1.5 text-xs leading-5 font-bold text-primary-foreground"
          aria-label={`${count} waiting for you`}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

/** One line in the settings menu. */
function MenuLink({ href, icon: Icon, label, active, onPick }) {
  return (
    <Link
      href={href}
      onClick={onPick}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm font-medium whitespace-nowrap text-brand-6 transition-colors hover:bg-surface-3 hover:text-foreground',
        active && 'bg-ocean-cyan/10 text-foreground',
      )}
    >
      <Icon className={cn('size-4', active ? 'text-brand-5' : 'text-brand-6')} />
      {label}
    </Link>
  );
}

const initials = (name) =>
  name
    .split(/\s+/)
    .map((part) => part.match(/\p{L}/u)?.[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

export function Sidebar() {
  const fullPath = usePathname();
  const pathname = stripPortal(fullPath);
  const router = usePortalRouter();
  const { user } = useAuth();
  const { projects, todos, tasks, assignments, meetings } = useWorkspace();
  const [menuOpen, setMenuOpen] = useState(false);
  const meetingsSoon = meetings.filter(isSoon).length;
  const waitingWork = assignments.filter(myAction).length;
  const action = useAction();
  const canCreate =
    user.globalRole === 'admin' || user.canCreateProjects || user.canAssignWork;
  const openTasks = tasks.filter(
    (t) => t.status !== 'done' && t.project.status !== 'completed',
  ).length;
  const onSettingsPage = ['/profile', '/help', '/admin'].includes(pathname);

  return (
    <nav className="side-dock stagger-nav flex h-full flex-col gap-0.5 border-r border-line bg-sidebar p-[16px]">
      {/* As tall as the top bar, so one line runs across both; then room to breathe. */}
      <div className="-mx-[16px] -mt-[16px] mb-3.5 flex h-14 shrink-0 items-center border-b border-line px-[14px]">
        <Logo
          className="min-w-0 gap-2"
          markClassName="size-8 shrink-0"
          nameClassName="min-w-0 truncate text-[15px] font-bold tracking-tight whitespace-nowrap"
        />
      </div>

      <Item
        href="/"
        icon={Briefcase}
        label="Work"
        count={waitingWork}
        active={pathname === '/' || pathname.startsWith('/work')}
      />
      {(user.globalRole === 'admin' || user.canAssignWork) && (
        <Item
          href="/employees"
          icon={Users}
          label="Partners"
          active={pathname === '/employees'}
        />
      )}
      <Item
        href="/meetings"
        icon={CalendarClock}
        label="Meetings"
        active={pathname === '/meetings'}
      />
      <Item
        href="/reminders"
        icon={BellRing}
        label="Reminders"
        count={meetingsSoon}
        active={pathname === '/reminders'}
      />
      <Item href="/points" icon={Award} label="Points" active={pathname === '/points'} />
      <Item
        href="/todos"
        icon={Bell}
        label="Project to-dos"
        count={todos.length}
        active={pathname === '/todos'}
      />
      <Item
        href="/tasks"
        icon={ListChecks}
        label="Project tasks"
        hint={openTasks ? `${openTasks} open` : undefined}
        active={pathname === '/tasks'}
      />

      {/* Projects take all the space that is left, and scroll on their own. */}
      <div className="mt-3 mb-0.5 flex shrink-0 items-center justify-between px-3">
        <p className="text-xs font-bold tracking-wide text-brand-6 uppercase">Projects</p>
        {canCreate && (
          <Link
            href="/new"
            aria-label="New project"
            title="New project"
            className="grid size-6 place-items-center rounded-md text-brand-6 transition hover:bg-hover hover:text-foreground"
          >
            <Plus className="size-4" />
          </Link>
        )}
      </div>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-x-hidden overflow-y-auto">
        {projects.length === 0 && (
          <p className="px-3 py-1 text-sm text-brand-6">No projects yet</p>
        )}
        {projects.map((p) => (
          <Item
            key={p._id}
            href={`/projects/${p._id}`}
            icon={Hash}
            label={p.title}
            count={todos.filter((t) => t.projectId === p._id).length}
            muted={p.status === 'completed' || p.status === 'draft'}
            active={pathname.startsWith(`/projects/${p._id}`)}
          />
        ))}
      </div>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverAnchor asChild>
          {/* You: name, one settings menu, sign out. */}
          <div className="mt-2 flex shrink-0 items-center gap-2 rounded-xl border border-line bg-surface-2 p-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-surface-3 text-sm font-bold text-ice-1 ring-1 ring-line">
              {initials(user.name)}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold text-foreground">
                {user.name}
              </span>
              <span className="block truncate text-xs text-brand-6">
                {user.globalRole === 'admin'
                  ? 'Administrator'
                  : user.canAssignWork
                    ? 'Admin'
                    : [user.designation, teamName(user.team)]
                        .filter(Boolean)
                        .join(' · ') || 'Partner'}
              </span>
            </span>

            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Settings"
                title="Settings"
                className={cn(
                  'grid size-8 place-items-center rounded-lg text-brand-6 transition hover:bg-hover hover:text-foreground data-[state=open]:bg-hover data-[state=open]:text-foreground',
                  onSettingsPage &&
                    'bg-ocean-cyan/10 text-brand-5 ring-1 ring-ocean-cyan/25',
                )}
              >
                <Settings className="size-[18px]" />
              </button>
            </PopoverTrigger>

            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              disabled={action.busy}
              className="grid size-8 place-items-center rounded-lg text-brand-6 transition hover:bg-hover hover:text-foreground"
              onClick={() =>
                action.run(async () => {
                  await api('/auth/logout', { method: 'POST' });
                  router.replace('/login');
                })
              }
            >
              <LogOut className="size-[18px]" />
            </button>
          </div>
        </PopoverAnchor>
        <PopoverContent
          side="top"
          align="start"
          sideOffset={8}
          className="w-(--radix-popover-trigger-width) p-1.5"
        >
          <MenuLink
            href="/profile"
            icon={Phone}
            label="My details & password"
            active={pathname === '/profile'}
            onPick={() => setMenuOpen(false)}
          />
          <MenuLink
            href="/help"
            icon={CircleHelp}
            label="How it works"
            active={pathname === '/help'}
            onPick={() => setMenuOpen(false)}
          />
          {user.globalRole === 'admin' && (
            <MenuLink
              href="/admin"
              icon={ShieldCheck}
              label="Access"
              active={pathname === '/admin'}
              onPick={() => setMenuOpen(false)}
            />
          )}
        </PopoverContent>
      </Popover>
    </nav>
  );
}
