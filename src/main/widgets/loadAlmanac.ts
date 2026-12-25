import type { AlmanacQuery, AlmanacWidget } from '../../shared/widgets/almanac';
import { almanacWidget } from '../almanac/almanacWidget';

export function loadAlmanac({ m, s }: AlmanacQuery): Promise<AlmanacWidget | null> {
  return almanacWidget(`${m}-01`, s, 'month');
}
