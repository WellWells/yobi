import type { SharedListPlace } from './mapsList';
import type { RouteAnswer, RouteStep, TravelMode, Trip } from './mapsRoute';
import type { FoundPlace } from './mapsService';
import type { MapsPlace, PlaceDetails } from './placeNode';

const TRIPS_SHOWN = 4;
const TOPICS_SHOWN = 12;

type View = Record<string, unknown>;

function compact(view: View): View {
  return Object.fromEntries(Object.entries(view).filter(([, value]) =>
    value !== null && value !== undefined && value !== '' && value !== false && !(Array.isArray(value) && value.length === 0)));
}

function commonView(place: MapsPlace): View {
  return {
    name: place.name,
    type: place.categories.slice(0, 3).join(', '),
    rating: place.rating,
    reviews: place.reviews,
    address: place.address,
    permanently_closed: place.permanentlyClosed,
    phone: place.phone,
    website: place.website,
  };
}

function openView(place: MapsPlace): View {
  return place.openNow === null || place.permanentlyClosed ? {} : { open_now: place.openNow };
}

export function placeView(place: FoundPlace): View {
  return {
    ...compact({ ...commonView(place), distance_m: place.distanceMeters, hours_today: place.hoursToday, link: place.link }),
    ...openView(place),
  };
}

export function placeDetailsView(place: PlaceDetails): View {
  return {
    ...compact({
      ...commonView(place),
      coordinate: place.coordinate ? `${place.coordinate.lat},${place.coordinate.lng}` : '',
      description: place.description,
      hours: place.hours,
      reviews_by_star: place.stars.length > 0 ? Object.fromEntries(place.stars.map((count, index) => [index + 1, count])) : null,
      review_topics: place.topics.slice(0, TOPICS_SHOWN).map(({ topic, mentions }) => `${topic} (${mentions})`),
      amenities: place.amenities.map(({ group, has, hasNot }) => compact({ group, has, has_not: hasNot })),
      link: place.link,
    }),
    ...openView(place),
  };
}

function km(meters: number | null): number | null {
  return meters === null ? null : Math.round(meters / 100) / 10;
}

function stepView({ ride, minutes, meters }: RouteStep): View {
  if (!ride) return compact({ walk_minutes: minutes, meters });
  return compact({
    ride: [ride.vehicle, ride.line].filter(Boolean).join(' '),
    toward: ride.headsign,
    from: ride.from,
    departs: ride.departs.slice(11),
    to: ride.to,
    arrives: ride.arrives.slice(11),
    stops: ride.stops,
    exit: ride.exit,
    minutes,
  });
}

function tripView(trip: Trip, transit: boolean): View {
  const base = {
    minutes: trip.minutes,
    km: km(trip.meters),
    with_traffic: trip.trafficMinutes ? `${trip.trafficMinutes[0]}-${trip.trafficMinutes[1]} minutes` : '',
  };
  if (transit) {
    return compact({
      ...base, departs: trip.departs, arrives: trip.arrives, fare: trip.fare, steps: trip.legs.flatMap((leg) => leg.steps.map(stepView)),
    });
  }
  return compact({
    ...base,
    via: trip.via,
    parts: trip.legs.length > 1 ? trip.legs.map((leg) => ({ minutes: leg.minutes, km: km(leg.meters) })) : null,
  });
}

export function routeView(answer: RouteAnswer, mode: TravelMode): View {
  return {
    stops: answer.stops.map(({ name, address }) => compact({ name, address })),
    mode,
    routes: answer.trips.slice(0, TRIPS_SHOWN).map((trip) => tripView(trip, mode === 'transit')),
    minutes_by_mode: answer.minutesByMode,
    link: answer.link,
  };
}

export function listView(place: SharedListPlace): View {
  return compact({ name: place.name, note: place.note, address: place.address, link: place.link });
}
