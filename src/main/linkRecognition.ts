import { app } from 'electron';
import { IPC } from '../shared/types';
import { linkSiteFilter, resolveLinkRecognition } from '../shared/linkRecognition';
import type { LinkRecognitionState, LinkSiteFilter } from '../shared/linkRecognition';
import { config } from './config';
import { sendToRenderer } from './helpers';
import { userRegion } from './userRegion';

export function mapsLinksRecognized(): boolean {
  return config.linkRecognition?.maps !== false;
}

export function currentLinkRecognition(): LinkRecognitionState {
  return resolveLinkRecognition(config.linkRecognition ?? {}, userRegion(app.getPreferredSystemLanguages(), config));
}

export function currentLinkSiteFilter(): LinkSiteFilter {
  return linkSiteFilter(currentLinkRecognition());
}

export function broadcastLinkRecognition(): void {
  sendToRenderer(IPC.LINK_RECOGNITION_CHANGED, currentLinkRecognition());
}
