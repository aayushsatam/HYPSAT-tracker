'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

/** A small two-way switch. It is the same everywhere in the app. */
export function ThemeToggle({ className }) {
  const { theme, setTheme } = useTheme();
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const index = theme === 'light' ? 0 : 1;

  function choose(value, event) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (value === theme || still || !document.startViewTransition) {
      setTheme(value);
      return;
    }
    const page = document.documentElement;
    const box = event.currentTarget.getBoundingClientRect();
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    // Just far enough to reach the farthest corner, so the whole sweep is visible.
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    );
    page.style.setProperty('--reveal-r', `${radius}px`);
    page.style.setProperty('--reveal-x', `${x}px`);
    page.style.setProperty('--reveal-y', `${y}px`);
    document.startViewTransition(() => {
      // Applied at once, so the browser can photograph the new colours.
      page.classList.toggle('dark', value === 'dark');
      page.classList.toggle('light', value === 'light');
      page.style.colorScheme = value;
      setTheme(value);
    });
  }

  return (
    <div
      role="radiogroup"
      aria-label="Colour theme"
      className={cn(
        'relative inline-grid h-9 grid-cols-2 rounded-full border border-edge bg-surface-2 p-0.5',
        className,
      )}
    >
      {ready && (
        <span
          aria-hidden="true"
          className="absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-ocean-cyan transition-transform duration-500 ease-[cubic-bezier(0.65,0,0.35,1)]"
          style={{ transform: `translateX(${index * 100}%)` }}
        />
      )}
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = ready && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={`${label} mode`}
            title={`${label} mode`}
            onClick={(event) => choose(value, event)}
            className={cn(
              'relative z-10 grid w-10 place-items-center rounded-full transition-colors',
              active ? 'text-primary-foreground' : 'text-brand-6 hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
          </button>
        );
      })}
    </div>
  );
}
