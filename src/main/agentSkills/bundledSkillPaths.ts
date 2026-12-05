import { app } from 'electron';
import * as path from 'node:path';

export function bundledSkillsRoot(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'skills') : path.join(__dirname, '../../assets/skills');
}
