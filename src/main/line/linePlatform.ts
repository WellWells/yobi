export function lineCoreShipped(platform: string = process.platform): boolean {
  return platform === 'win32';
}

export async function lineUnavailableHere(platform: string = process.platform): Promise<boolean> {
  if (lineCoreShipped(platform)) return false;
  const { nativeCoreProblem } = await import('./nativeLineCore');
  return (await nativeCoreProblem()) !== '';
}
