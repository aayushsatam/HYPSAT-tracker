import { cn } from '@/lib/utils';

const SHADES = ['bg-brand-3', 'bg-brand-4', 'bg-brand-2', 'bg-brand-1'];

const initials = (name = '?') =>
  name
    .split(/\s+/)
    .map((part) => part.match(/\p{L}/u)?.[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase() || '?';

const shadeOf = (name = '') =>
  SHADES[[...name].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % SHADES.length];

/** A round person badge: initials on one of the brand greens. */
export function Avatar({ name, className, style }) {
  return (
    <span
      aria-hidden="true"
      style={style}
      className={cn(
        'grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold text-white ring-1 ring-edge',
        shadeOf(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}
