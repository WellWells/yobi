import { useWebSession } from '../web/webSession';
import { hostPlatform } from './hostPlatform';
import { isWebClient } from './webClient';

export const computerPlatform: typeof hostPlatform = (isWebClient() && useWebSession.getState().session?.platform) || hostPlatform;

export const computerIsMac = computerPlatform === 'darwin';
