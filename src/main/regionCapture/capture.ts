import { desktopCapturer, screen, systemPreferences } from 'electron';
import type { Display, NativeImage } from 'electron';
import { captureRequestSize, downscaleTarget, matchSourcesToDisplays } from './geometry';

export type ScreenAccess = 'ok' | 'ask' | 'denied';

export function screenAccessVerdict(platform: NodeJS.Platform, status: string): ScreenAccess {
  if (platform !== 'darwin') return 'ok';
  if (status === 'granted') return 'ok';
  if (status === 'not-determined') return 'ask';
  if (status === 'denied' || status === 'restricted') return 'denied';
  return 'ok';
}

export function screenAccess(): ScreenAccess {
  if (process.platform !== 'darwin') return 'ok';
  return screenAccessVerdict(process.platform, systemPreferences.getMediaAccessStatus('screen'));
}

export const SCREEN_RECORDING_SETTINGS_URL = 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

export async function raiseScreenAccessPrompt(): Promise<void> {
  try {
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } });
  } catch {
  }
}

export interface DisplayShot {
  display: Display;
  image: NativeImage;
}

export async function captureAllDisplays(): Promise<DisplayShot[]> {
  const displays = screen.getAllDisplays();
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: captureRequestSize(displays),
  });
  const shots: DisplayShot[] = [];
  for (const { display, source } of matchSourcesToDisplays(sources, displays)) {
    let image = source.thumbnail;
    if (image.isEmpty()) continue;
    const target = downscaleTarget(image.getSize(), display);
    if (target) image = image.resize({ ...target, quality: 'best' });
    shots.push({ display, image });
  }
  return shots;
}
