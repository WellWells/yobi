import * as path from 'node:path';
import { app } from 'electron';

export const PEOPLE_DIR_NAME = 'people';

export function peopleRoot(): string {
  return path.join(app.getPath('userData'), PEOPLE_DIR_NAME);
}

export function isPersonsFile(file: string): boolean {
  return path.dirname(path.dirname(path.resolve(file))) === path.resolve(peopleRoot());
}
