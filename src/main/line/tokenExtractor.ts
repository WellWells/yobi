import { LineError } from './errors';
import { nativeScanTokens } from './nativeLineCore';

export interface TokenScanDeps {
  platform?: NodeJS.Platform;
  scan?: () => Promise<string[]>;
}

export async function extractAccessTokens(deps?: TokenScanDeps): Promise<string[]> {
  const platform = deps?.platform ?? process.platform;
  if (platform !== 'win32') throw new LineError('UNSUPPORTED_PLATFORM', 'Reading the LINE token is only available on Windows.');
  return deps?.scan ? deps.scan() : nativeScanTokens();
}
