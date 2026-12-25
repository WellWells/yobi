import { logAccess } from './agentAccessLog';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app } from 'electron';
import { isRecordingFile } from '../../../shared/attachmentFormats';
import { expandHome } from '../../homePath';

export function appPrivateDirs(): string[] {
  try {
    const dir = app.getPath('userData');
    return dir ? [dir] : [];
  } catch {
    return [];
  }
}

const HOME_VARIABLE = /^(?:%userprofile%|\$env:(?:userprofile|home)|\$\{home\}|\$home)(?=$|[\\/])/i;
const OTHER_VARIABLE = /^(?:\$env:[A-Za-z_][\w()]*|%[A-Za-z_][\w()]*%)(?=$|[\\/])/i;
const LONG_PATH_PREFIX = /^[\\/]{2}\?[\\/](?=[A-Za-z]:)/;

export function expandAgentPath(raw: string): string {
  const trimmed = raw.trim().replace(LONG_PATH_PREFIX, '');
  const home = HOME_VARIABLE.exec(trimmed);
  if (home) return expandHome(`~${trimmed.slice(home[0].length)}`);
  return expandHome(trimmed);
}

export function driveRelativeReason(raw: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform !== 'win32') return null;
  const asked = expandAgentPath(raw);
  if (!/^[A-Za-z]:(?![\\/])/.test(asked)) return null;
  return `access denied: "${raw.trim()}" is a drive-relative path (no slash after the drive letter), which Windows resolves against a hidden per-drive folder. Write the full path instead, e.g. ${asked.slice(0, 2)}/folder/file.txt.`;
}

export function unexpandedVariableReason(raw: string): string | null {
  const variable = OTHER_VARIABLE.exec(expandAgentPath(raw));
  if (!variable) return null;
  return `access denied: "${raw.trim()}" starts with ${variable[0]}, an environment variable the file tools do not expand (only the home folder: ~, $HOME, %USERPROFILE%). Write the full path instead.`;
}

export const FILE_READ_MAX_BYTES = 20 * 1024 * 1024;

const OWN_READER_EXTENSIONS: ReadonlySet<string> = new Set(['.pdf', '.docx', '.xlsx', '.pptx', '.doc', '.xls', '.ppt']);

export async function fileReadRefusal(abs: string, asked: string, listen?: string): Promise<string | null> {
  let stat;
  try {
    stat = await fs.stat(abs);
  } catch {
    return null;
  }
  if (!stat.isFile()) {
    logAccess('read', stat.isDirectory() ? 'folder' : 'not_regular', { target: abs });
    return stat.isDirectory()
      ? `"${asked}" is a folder, not a file. Use file_list to see what is in it.`
      : `"${asked}" is not a regular file (a device or a pipe), so it cannot be read.`;
  }
  if (isRecordingFile(abs)) {
    if (/^(?:1|true)$/i.test((listen ?? '').trim())) return null;
    logAccess('read', 'invalid_arguments', { target: abs });
    return `"${asked}" is a recording, and nothing was read or sent. To get what is said in it, send file_read again with "listen": "1": Google's Gemini then hears the whole file and writes the words down. Do that only when the words are needed, never to find out what kind of file it is.`;
  }
  if (OWN_READER_EXTENSIONS.has(path.extname(abs).toLowerCase())) return null;
  if (stat.size <= FILE_READ_MAX_BYTES) return null;
  logAccess('read', 'too_large', { target: abs });
  const mb = (stat.size / 1024 / 1024).toFixed(0);
  return `"${asked}" is ${mb} MB, over the ${FILE_READ_MAX_BYTES / 1024 / 1024} MB file_read reads: it is not a text file to read whole (a video, an archive or a disk image). Do not retry it; use a tool made for that kind of file, or tell the user.`;
}

