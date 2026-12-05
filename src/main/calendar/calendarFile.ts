import type Store from 'electron-store';
import { openStoreWithRecovery } from '../configStore';
import { getConfigDir } from '../configPaths';
import type { CalDavProviderId } from '../../shared/calDav';

export interface StoredCalendar {
  id: string;
  name: string;
  urlEncrypted: string;
}

export interface StoredDavCalendar {
  id: string;
  name: string;
  url: string;
  writable: boolean;
  color: string;
}

export interface StoredDavHome {
  rootUrl: string;
  principalUrl: string;
  homeUrl: string;
}

export interface StoredDavAccount {
  id: string;
  provider: CalDavProviderId;
  server: string;
  home?: StoredDavHome;
  username: string;
  passwordEncrypted: string;
  mailAccountId?: string;
  calendars: StoredDavCalendar[];
}

export interface CalendarStoreShape {
  calendars: StoredCalendar[];
  caldavAccounts?: StoredDavAccount[];
}

let store: Store<CalendarStoreShape> | null = null;

export function calendarFile(): Store<CalendarStoreShape> {
  if (!store) {
    store = openStoreWithRecovery<CalendarStoreShape>('calendars', getConfigDir(), { calendars: [] });
  }
  return store;
}
