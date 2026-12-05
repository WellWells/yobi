import * as path from 'node:path';
import { getOutputDir } from './files';

export async function isInsideOutputDir(filePath: string): Promise<boolean> {
  if (!filePath || typeof filePath !== 'string') return false;
  const resolved = path.resolve(filePath);
  const outputDir = await getOutputDir();
  return resolved.startsWith(outputDir + path.sep) || resolved === outputDir;
}
