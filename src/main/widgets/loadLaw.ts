import type { LawQuery, LawWidget } from '../../shared/widgets/law';
import { lawStore } from '../twLaw/lawConnection';
import { lawArticleFor } from '../twLaw/lawWidget';

export function loadLaw(query: LawQuery): Promise<LawWidget | null> {
  const index = lawStore().held();
  if (!index) return Promise.reject(new Error('no law index on this computer'));
  return Promise.resolve(lawArticleFor(index, query));
}
