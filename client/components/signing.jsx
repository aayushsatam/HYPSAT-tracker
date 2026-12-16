'use client';

import { useEffect, useRef } from 'react';
import SignaturePad from 'signature_pad';
import { Button } from '@/components/ui/button';

export function DrawArea({ padRef }) {
  const canvas = useRef(null);
  useEffect(() => {
    // Match the drawing surface to its on-screen size so strokes follow the pointer.
    const element = canvas.current;
    element.width = element.offsetWidth || 500;
    element.height = element.offsetHeight || 160;
    const pad = new SignaturePad(element);
    padRef.current = pad;
    return () => pad.off();
  }, [padRef]);
  return (
    <div className="space-y-2">
      <canvas
        ref={canvas}
        width={500}
        height={160}
        aria-label="Draw your signature here"
        className="h-40 w-full max-w-[500px] touch-none rounded-lg border-2 border-dashed bg-white"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => padRef.current.clear()}
      >
        Clear
      </Button>
    </div>
  );
}
