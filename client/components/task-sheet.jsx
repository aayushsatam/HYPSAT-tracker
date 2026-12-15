'use client';

import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fileUrl } from '@/lib/api';

/** One click: the designed PDF of every task with its deadline, updates and signature. */
export function TaskSheetButton({ assignments }) {
  if (!assignments.some((a) => a.status !== 'cancelled')) return null;
  return (
    <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
      <a href={fileUrl('/assignments/sheet')}>
        <Download /> Download task sheet
      </a>
    </Button>
  );
}
