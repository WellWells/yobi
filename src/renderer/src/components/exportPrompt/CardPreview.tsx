import React, { Suspense, startTransition, useEffect, useState } from 'react';
import type { MarkdownCaptureRequest } from '../../../../shared/types';
import { CardSchematic } from './CardSchematic';

const LiveCard = React.lazy(() => import('./LiveCard'));

type SchematicProps = React.ComponentProps<typeof CardSchematic>;

interface Props extends SchematicProps {
  request: MarkdownCaptureRequest | null;
  onMeasure: (logicalHeight: number) => void;
}

export const CardPreview: React.FC<Props> = ({ request, onMeasure, ...schematic }) => {
  const [live, setLive] = useState(false);
  useEffect(() => {
    startTransition(() => setLive(true));
  }, []);

  const fallback = <CardSchematic {...schematic} />;
  if (!request || !live) return fallback;
  return (
    <Suspense fallback={fallback}>
      <LiveCard request={request} boxWidth={schematic.boxWidth} onMeasure={onMeasure} />
    </Suspense>
  );
};
