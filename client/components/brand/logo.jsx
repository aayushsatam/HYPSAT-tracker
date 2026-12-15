import { useId } from 'react';
import { cn } from '@/lib/utils';

/**
 * The Travoinspire mark: a plane over a globe, in the brand greens.
 * Use <Logo /> for mark + name, or <LogoMark /> on its own.
 */
export function LogoMark({ className = 'size-10', animated = false }) {
  const uid = useId().replace(/:/g, '');
  const body = `${uid}-body`;
  const ring = `${uid}-ring`;
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      aria-hidden="true"
      style={animated ? { animation: 'pill-float 2.4s ease-in-out infinite' } : undefined}
    >
      <defs>
        <linearGradient id={body} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e4f6ec" />
          <stop offset="0.45" stopColor="#4fa577" />
          <stop offset="1" stopColor="#1d5a3e" />
        </linearGradient>
        <linearGradient id={ring} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#84c9a0" />
          <stop offset="1" stopColor="#2f8a5b" />
        </linearGradient>
      </defs>

      {/* Globe */}
      <circle
        cx="24"
        cy="24"
        r="15"
        fill="#2f8a5b"
        fillOpacity="0.22"
        stroke={`url(#${ring})`}
        strokeWidth="1.8"
      />
      <ellipse
        cx="24"
        cy="24"
        rx="6.5"
        ry="15"
        fill="none"
        stroke={`url(#${ring})`}
        strokeWidth="1.2"
        strokeOpacity="0.7"
      />
      <path
        d="M9.5 24h29M12 16.5h24M12 31.5h24"
        stroke={`url(#${ring})`}
        strokeWidth="1.2"
        strokeOpacity="0.7"
        fill="none"
      />

      {/* Plane */}
      <path
        d="M40 8 20 25l-9-3 29-14Zm0 0L27 38l-4-11"
        fill={`url(#${body})`}
        stroke="#fff"
        strokeOpacity="0.5"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Mark and name together. */
export function Logo({ className, markClassName = 'size-10', nameClassName }) {
  return (
    <span className={cn('inline-flex items-center gap-3', className)}>
      <LogoMark className={markClassName} />
      <span className={cn('font-semibold tracking-tight text-foreground', nameClassName)}>
        Travoinspire Project Tracker
      </span>
    </span>
  );
}
