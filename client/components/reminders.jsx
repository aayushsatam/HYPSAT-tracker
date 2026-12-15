'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { usePortalRouter } from '@/components/link';
import { useAuth } from '@/lib/auth';
import { stripPortal } from '@/lib/portal';
import { myAction } from '@/lib/work';
import { useWorkspace } from '@/lib/workspace';

const SHOWN_AT_ONCE = 3;
const REMINDER_MS = 9000; // matches .reminder-toast in globals.css

/** Everything waiting for this person right now. */
function waiting({ assignments, todos }) {
  const work = assignments.filter(myAction).map((a) => ({
    key: `work:${a._id}:${myAction(a)}`,
    title: myAction(a),
    detail: a.title,
    action: 'Open',
    href: `/work/${a._id}`,
  }));
  // Your own unfinished draft is not news: it stays on the to-do list without popping up.
  const projects = todos
    .filter((t) => t.action !== 'Open draft')
    .map((t) => ({ ...t, title: t.text }));
  return [...work, ...projects];
}

/** Pops up each waiting item once per browser tab, at the bottom right. */
export function Reminders() {
  const { user } = useAuth();
  const { assignments, todos, extrasReady } = useWorkspace();
  const router = usePortalRouter();
  const page = stripPortal(usePathname());

  useEffect(() => {
    if (!extrasReady) return;
    const store = `reminded:${user.id}`;
    const seen = new Set(JSON.parse(sessionStorage.getItem(store) ?? '[]'));
    const fresh = waiting({ assignments, todos }).filter((item) => !seen.has(item.key));
    if (!fresh.length) return;
    const show = (id, title, detail, label, href) =>
      toast(title, {
        id,
        description: detail,
        duration: REMINDER_MS,
        className: 'reminder-toast',
        icon: <BellRing className="size-4 text-brand-5" />,
        action: { label, onClick: () => href && router.push(href) },
      });
    // Nothing to point at when you are already looking at it.
    const elsewhere = fresh.filter(
      (item) => !item.href || item.href.split('?')[0] !== page,
    );
    for (const item of elsewhere.slice(0, SHOWN_AT_ONCE)) {
      show(item.key, item.title, item.detail, item.action, item.href);
    }
    const more = elsewhere.length - SHOWN_AT_ONCE;
    if (more > 0) {
      show('more', `${more} more waiting for you`, 'See your work list', 'Open', '/');
    }
    for (const item of fresh) seen.add(item.key);
    sessionStorage.setItem(store, JSON.stringify([...seen]));
  }, [extrasReady, assignments, todos, user.id, router, page]);

  return null;
}
