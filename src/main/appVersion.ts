import { app } from 'electron';
import { version } from '../../package.json';

export function getAppVersion(): string {
  return app.isPackaged ? app.getVersion() : version;
}
