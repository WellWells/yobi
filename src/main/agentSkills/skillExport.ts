import * as path from 'node:path';
import AdmZip from 'adm-zip';
import { writeFileAtomic } from '../atomicWrite';
import { sendLog } from '../helpers';
import { installedSkillDir } from './skillStore';
import { scanSkillFiles } from './skillFiles';

export async function exportSkillZip(name: string, targetFile: string): Promise<boolean> {
  const dir = await installedSkillDir(name);
  if (!dir) return false;
  const scan = await scanSkillFiles(dir);
  const zip = new AdmZip();
  for (const file of scan.files) {
    const zipPath = `${name}/${file.rel}`;
    const slash = zipPath.lastIndexOf('/');
    zip.addLocalFile(file.abs, zipPath.slice(0, slash), zipPath.slice(slash + 1));
  }
  await writeFileAtomic(targetFile, zip.toBuffer());
  sendLog(`🧩 [Skills] exported "${name}" (${scan.files.length} files) to ${path.basename(targetFile)}`);
  return true;
}
