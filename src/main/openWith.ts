import { spawn } from 'node:child_process';

function launchDetached(command: string, args: string[], verbatim = false): void {
  const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: verbatim });
  child.on('error', () => {});
  child.unref();
}

export function openWithChooser(filePath: string): boolean {
  if (process.platform === 'win32') {
    launchDetached('rundll32.exe', [`shell32.dll,OpenAs_RunDLL ${filePath}`], true);
    return true;
  }
  if (process.platform === 'darwin') {
    launchDetached('open', ['-t', filePath]);
    return true;
  }
  return false;
}
