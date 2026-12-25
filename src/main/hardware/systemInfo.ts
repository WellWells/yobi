type SystemInformation = typeof import('systeminformation');

export async function systemInfo(): Promise<SystemInformation> {
  return (await import('systeminformation')).default;
}
