import type { MetroQuery, MetroWidget } from '../../shared/widgets/metro';
import { metroService } from '../rail/railConnection';

export function loadMetro(query: MetroQuery): Promise<MetroWidget> {
  return metroService().stationNow(query);
}
