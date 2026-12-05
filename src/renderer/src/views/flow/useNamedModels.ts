import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../../store/appStore';
import type { NamedModel } from './flowCapabilities';

export function useNamedModels(): readonly NamedModel[] {
  return useAppStore(useShallow((s) => [...s.byokModels, ...s.byokGroupModels]));
}
