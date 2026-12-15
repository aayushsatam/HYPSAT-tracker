import { ShieldCheck, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Says which section you are in: a quiet pill at the middle of the top bar. */
export function SectionMark({ admin, className }) {
  const Icon = admin ? ShieldCheck : UserRound;
  return (
    <p
      className={cn(
        'pointer-events-none absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded-full border border-edge bg-surface-2/70 px-3.5 py-1 text-sm font-medium whitespace-nowrap text-foreground animate-in duration-700 fade-in',
        className,
      )}
    >
      <Icon className="size-4 text-brand-5" />
      {admin ? 'Admin section' : 'Partner section'}
    </p>
  );
}
