import { useAppStore, type LayoutMode } from '../store/appStore';
import { useHandheld } from './useHandheld';

export function useLayoutMode(): LayoutMode {
  const chosen = useAppStore((s) => s.layoutMode);
  return useHandheld() ? 'stacked' : chosen;
}
