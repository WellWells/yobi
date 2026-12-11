import { placeButtonLine } from '../../shared/placeLine';
import type { PlaceCard } from '../../shared/types';
import { t } from '../i18n';

export function placeCardChoices(card: PlaceCard, strings: Record<string, string>): Array<{ label: string; line: string }> {
  return card.actions.map((action) => ({
    label: t(strings, action === 'analyze' ? 'placeCard.analyze' : 'placeCard.photos'),
    line: placeButtonLine(card.link, action),
  }));
}
