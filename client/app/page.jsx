import { Suspense } from 'react';
import { AuthPage } from '@/components/auth/auth-page';
import { BrandLoader } from '@/components/brand/loader';

export const metadata = { title: 'Sign in · Travoinspire Project Tracker' };

// The first page: choose Admin or Employee and sign in, all in one place.
export default function Home() {
  return (
    <Suspense fallback={<BrandLoader message="Getting things ready" />}>
      <AuthPage />
    </Suspense>
  );
}
