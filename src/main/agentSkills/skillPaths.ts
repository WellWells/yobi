import { app } from 'electron';
import * as path from 'node:path';

export function skillsRoot(): string {
  return path.join(app.getPath('userData'), 'skills');
}

export function skillStagingRoot(): string {
  return path.join(app.getPath('userData'), 'skills-staging');
}

export const SKILL_STATE_FILE = '.state.json';
