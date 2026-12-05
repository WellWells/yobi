import React from 'react';
import { Box } from '@mantine/core';
import { isMainView, useAppStore } from '../../store/appStore';

interface FreezeProps {
  shown: boolean;
  pending?: boolean;
  children: React.ReactNode;
}

export function freezeUnchanged(_prev: FreezeProps, next: FreezeProps): boolean {
  return !next.shown || Boolean(next.pending);
}

const Frozen = React.memo(({ children }: FreezeProps) => <>{children}</>, freezeUnchanged);
Frozen.displayName = 'Frozen';

export function SearchSection({ shown, children }: { shown: boolean; children: React.ReactNode }): React.ReactElement {
  return (
    <Box display={shown ? 'block' : 'none'}>
      <Frozen shown={shown}>{children}</Frozen>
    </Box>
  );
}

const PageOnScreen = React.createContext(false);

export function usePageOnScreen(): boolean {
  return React.useContext(PageOnScreen);
}

export function FreezeWhileHidden({ shown, pending, children }: FreezeProps): React.ReactElement {
  const open = useAppStore((s) => !isMainView(s.currentView));
  return (
    <PageOnScreen.Provider value={open && shown}>
      <Frozen shown={open && shown} pending={pending}>{children}</Frozen>
    </PageOnScreen.Provider>
  );
}
