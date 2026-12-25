import type { PlaceQuery, PlaceWidget } from '../../shared/widgets/place';
import { fitted, readReviews } from '../maps/placeWidget';
import { placeLink } from '../maps/placeNode';

export async function loadPlace(query: PlaceQuery): Promise<PlaceWidget | null> {
  const reviews = await readReviews(query);
  if (reviews.length === 0) return null;
  return fitted({
    k: 'place', v: 1, r: Date.now(), map: 'google', name: query.id, link: placeLink(query.id), words: '',
    kinds: [], topics: [], offers: [], days: [], photos: [], q: query, reviews,
  });
}
