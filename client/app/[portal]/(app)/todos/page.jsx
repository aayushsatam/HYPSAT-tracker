'use client';

import { InfoTip } from '@/components/info-tip';
import Link from '@/components/link';
import { ArrowRight, Bell, CircleCheck, PartyPopper } from 'lucide-react';
import { Loading } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { useWorkspace } from '@/lib/workspace';

export default function ProjectTodos() {
  const { todos, extrasReady } = useWorkspace();
  if (!extrasReady) return <Loading />;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <CircleCheck className="size-7" />
          </span>
          <div>
            <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
              Project to-dos
              <InfoTip>
                Signatures, check-ins, reports and minutes waiting for you.
              </InfoTip>
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        {todos.length > 0 && (
          <span className="flex items-center gap-2 rounded-full border border-line bg-surface py-2 pr-5 pl-2">
            <span className="grid size-9 place-items-center rounded-full bg-primary text-primary-foreground">
              <Bell className="size-4.5" />
            </span>
            <span className="font-heading text-2xl leading-none font-bold">
              {todos.length}
            </span>
            <span className="text-sm font-medium text-brand-6">Waiting for you</span>
          </span>
        )}
      </div>

      {todos.length === 0 && (
        <p className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-base text-brand-6">
          <PartyPopper className="size-6 text-brand-5" /> You are all caught up.
        </p>
      )}

      <div className="space-y-3">
        {todos.map((todo, i) => (
          <div
            key={todo.key}
            className="group flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition hover:-translate-y-0.5 hover:border-brand-4/50 hover:shadow-lg"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-4/15 text-base font-bold text-brand-5">
              {i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold">{todo.text}</p>
              {todo.detail && (
                <p className="mt-0.5 text-sm text-muted-foreground">{todo.detail}</p>
              )}
            </div>
            <Button asChild size="lg" className="h-11 px-5">
              <Link href={todo.href}>
                {todo.action}
                <ArrowRight className="transition-transform group-hover:translate-x-1" />
              </Link>
            </Button>
          </div>
        ))}
      </div>
    </>
  );
}
