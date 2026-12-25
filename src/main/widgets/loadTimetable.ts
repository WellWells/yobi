import type { TimetableQuery, TimetableWidget } from '../../shared/widgets/timetable';
import { metroService, railService } from '../rail/railConnection';

export function loadTimetable(query: TimetableQuery): Promise<TimetableWidget | null> {
  return (query.m === 'metro' ? metroService() : railService()).dayList(query);
}
