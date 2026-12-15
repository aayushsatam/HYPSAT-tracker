'use client';

import { ThemeProvider as NextThemes } from 'next-themes';

/** Light or dark, remembered between visits. Dark until the person chooses. */
export function ThemeProvider({ children }) {
  return (
    <NextThemes
      attribute="class"
      defaultTheme="dark"
      enableSystem={false}
      storageKey="tracker-theme"
    >
      {children}
    </NextThemes>
  );
}
