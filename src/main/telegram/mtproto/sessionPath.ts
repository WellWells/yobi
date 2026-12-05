import * as path from 'node:path';
import { getConfigDir } from '../../configPaths';

export const TELEGRAM_UPLOAD_SESSION_FILE = 'telegram-upload.session';

export function telegramUploadSessionPath(): string {
  return path.join(getConfigDir(), TELEGRAM_UPLOAD_SESSION_FILE);
}
