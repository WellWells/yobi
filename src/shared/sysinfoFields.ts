export type SysInfoCategory = 'system' | 'live' | 'hardware' | 'network' | 'version';

export interface SysInfoFieldDef {
  readonly key: string;
  readonly category: SysInfoCategory;
}

export const SYSINFO_FIELDS: readonly SysInfoFieldDef[] = [
  { key: 'os', category: 'system' },
  { key: 'platform', category: 'system' },
  { key: 'hostname', category: 'system' },
  { key: 'manufacturer', category: 'system' },
  { key: 'locale', category: 'system' },
  { key: 'timezone', category: 'system' },
  { key: 'uptime', category: 'system' },
  { key: 'time', category: 'system' },
  { key: 'timeLocal', category: 'system' },
  { key: 'cpuUsage', category: 'live' },
  { key: 'gpuUsage', category: 'live' },
  { key: 'gpuTemp', category: 'live' },
  { key: 'gpuMemoryUsed', category: 'live' },
  { key: 'battery', category: 'live' },
  { key: 'batteryCharging', category: 'live' },
  { key: 'deviceBatteries', category: 'live' },
  { key: 'lowBatteryDevices', category: 'live' },
  { key: 'deviceBatteryList', category: 'live' },
  { key: 'cpu', category: 'hardware' },
  { key: 'cpuSpeed', category: 'hardware' },
  { key: 'cpuCores', category: 'hardware' },
  { key: 'memoryTotal', category: 'hardware' },
  { key: 'memoryFree', category: 'hardware' },
  { key: 'memoryType', category: 'hardware' },
  { key: 'memoryModules', category: 'hardware' },
  { key: 'gpu', category: 'hardware' },
  { key: 'graphics', category: 'hardware' },
  { key: 'displays', category: 'hardware' },
  { key: 'motherboard', category: 'hardware' },
  { key: 'bios', category: 'hardware' },
  { key: 'disks', category: 'hardware' },
  { key: 'volumes', category: 'hardware' },
  { key: 'printers', category: 'hardware' },
  { key: 'localIp', category: 'network' },
  { key: 'publicIp', category: 'network' },
  { key: 'macAddress', category: 'network' },
  { key: 'gateway', category: 'network' },
  { key: 'netInterface', category: 'network' },
  { key: 'networkAdapters', category: 'network' },
  { key: 'dns', category: 'network' },
  { key: 'appVersion', category: 'version' },
  { key: 'electron', category: 'version' },
  { key: 'node', category: 'version' },
  { key: 'chrome', category: 'version' },
];

export const SYSINFO_CATEGORY_ORDER: readonly SysInfoCategory[] = ['system', 'live', 'hardware', 'network', 'version'];

export const SYSINFO_LIVE_FIELDS: ReadonlySet<string> = new Set(
  SYSINFO_FIELDS.filter((f) => f.category === 'live').map((f) => f.key),
);

export const DEFAULT_LOW_BATTERY_PERCENT = 20;

export const SYSINFO_PROBE_FIELDS: ReadonlySet<string> = new Set([
  ...SYSINFO_LIVE_FIELDS,
  'manufacturer',
  'cpuSpeed',
  'memoryType',
  'memoryModules',
  'graphics',
  'displays',
  'motherboard',
  'bios',
  'disks',
  'volumes',
  'printers',
  'macAddress',
  'gateway',
  'netInterface',
  'networkAdapters',
  'dns',
]);

export const SYSINFO_RUNTIME_FIELDS: ReadonlySet<string> = new Set([
  'electron',
  'node',
  'chrome',
]);

const SYSINFO_FIELD_KEYS = new Set(SYSINFO_FIELDS.map((f) => f.key));

export const SYSINFO_DEFAULT_FIELDS: readonly string[] = SYSINFO_FIELDS
  .map((f) => f.key)
  .filter((key) => key !== 'publicIp' && !SYSINFO_PROBE_FIELDS.has(key) && !SYSINFO_RUNTIME_FIELDS.has(key));

export function parseSysInfoFields(raw: string | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const key = part.trim();
    if (SYSINFO_FIELD_KEYS.has(key) && !seen.has(key)) {
      seen.add(key);
      result.push(key);
    }
  }
  return result;
}

export function resolveSysInfoSelection(
  config: { fields?: string; includeGpu?: string; includePublicIp?: string },
): string[] {
  if (config.fields !== undefined) return parseSysInfoFields(config.fields);
  if (config.includeGpu !== undefined || config.includePublicIp !== undefined) {
    const legacy = SYSINFO_FIELDS
      .map((f) => f.key)
      .filter((key) => key !== 'gpu' && key !== 'publicIp' && key !== 'locale' && !SYSINFO_PROBE_FIELDS.has(key));
    if (config.includeGpu !== 'false') legacy.push('gpu');
    if (config.includePublicIp === 'true') legacy.push('publicIp');
    return legacy;
  }
  return [...SYSINFO_DEFAULT_FIELDS];
}
