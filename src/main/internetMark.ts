import * as fs from 'node:fs/promises';

export async function markFromInternet(file: string): Promise<void> {
  if (process.platform !== 'win32') return;
  await fs.writeFile(`${file}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n').catch(() => {});
}
