import { useEffect, useState } from 'react';
import { draftIsFromLink, keepDraftFromLink } from '../utils/keptDraft';

export function useLinkedText(text: string): boolean {
  const [linked, setLinked] = useState(draftIsFromLink);
  useEffect(() => {
    if (text) return;
    setLinked(false);
    keepDraftFromLink(false);
  }, [text]);
  return linked;
}
