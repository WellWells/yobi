import * as os from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { withTimeout } from '../promiseRace';
import {
  describeDeviceBatteries, deviceBatteryRows, lowBatteryNames, mergeDeviceBatteries, type BatteryNode, type DeviceBattery, type LaptopBattery,
} from './deviceBattery';
import { USAGE_SAMPLE_MS, type GpuNeed, type GpuStatus } from './gpuStatus';
import { systemInfo } from './systemInfo';
import { readWindowsBatteryNodes, readWindowsLaptopBattery } from './windowsBattery';
import { readWindowsGpus } from './windowsGpu';

export interface LiveValue {
  text: string;
  variable: string;
  json: unknown;
}

export interface LiveSource {
  cpuUsage: () => Promise<number | null>;
  laptopBattery: () => Promise<LaptopBattery | null>;
  batteryNodes: () => Promise<BatteryNode[] | null>;
  gpus: (need: GpuNeed) => Promise<GpuStatus[] | null>;
}

export interface LiveOptions {
  lowBatteryPercent: number;
}

const READ_TIMEOUT_MS = 6_000;
const BYTES_PER_GB = 1024 ** 3;

const NONE: LiveValue = { text: 'none', variable: '', json: null };
const NOT_AVAILABLE: LiveValue = { text: 'not available', variable: '', json: null };
const UNKNOWN: LiveValue = { text: 'unknown', variable: '', json: null };

function cpuTimes(): { idle: number; total: number } {
  let idle = 0;
  let total = 0;
  for (const { times } of os.cpus()) {
    idle += times.idle;
    total += times.user + times.nice + times.sys + times.idle + times.irq;
  }
  return { idle, total };
}

async function readCpuUsage(): Promise<number | null> {
  const before = cpuTimes();
  await sleep(USAGE_SAMPLE_MS);
  const after = cpuTimes();
  const total = after.total - before.total;
  return total > 0 ? 100 * (1 - (after.idle - before.idle) / total) : null;
}

async function readSiBattery(): Promise<LaptopBattery> {
  const battery = await (await systemInfo()).battery();
  return { present: battery.hasBattery, percent: battery.hasBattery ? battery.percent : null, charging: battery.isCharging };
}

function systemSource(): LiveSource {
  if (process.platform === 'win32') {
    return {
      cpuUsage: readCpuUsage,
      laptopBattery: readWindowsLaptopBattery,
      batteryNodes: readWindowsBatteryNodes,
      gpus: readWindowsGpus,
    };
  }
  return { cpuUsage: readCpuUsage, laptopBattery: readSiBattery, batteryNodes: async () => null, gpus: async () => null };
}

function numberValue(value: number | null, unit: string): LiveValue {
  if (value === null) return NOT_AVAILABLE;
  const rounded = Math.round(value);
  return { text: `${rounded}${unit}`, variable: String(rounded), json: rounded };
}

function formatGb(bytes: number): string {
  return `${(bytes / BYTES_PER_GB).toFixed(1)} GB`;
}

function gpuJson(gpus: readonly GpuStatus[], need: GpuNeed): unknown {
  return gpus.map((gpu) => ({
    name: gpu.name,
    ...(need.usage ? { usage: gpu.usage === null ? null : Math.round(gpu.usage) } : {}),
    temperature: gpu.temperature === null ? null : Math.round(gpu.temperature),
    ...(need.memory ? { memoryUsed: gpu.memoryUsed === null ? null : formatGb(gpu.memoryUsed) } : {}),
    memoryTotal: gpu.memoryTotal > 0 ? formatGb(gpu.memoryTotal) : null,
  }));
}

function gpuValue(gpus: readonly GpuStatus[], need: GpuNeed, pick: (gpu: GpuStatus) => LiveValue): LiveValue {
  return gpus.length > 0 ? { ...pick(gpus[0]), json: gpuJson(gpus, need) } : NONE;
}

function gpuMemoryValue(gpu: GpuStatus): LiveValue {
  if (gpu.memoryUsed === null || gpu.memoryTotal <= 0) return NOT_AVAILABLE;
  const text = `${formatGb(gpu.memoryUsed)} / ${formatGb(gpu.memoryTotal)}`;
  return { text, variable: text, json: text };
}

function listValue(text: string, json: unknown): LiveValue {
  return { text: text || 'none', variable: text, json };
}

export async function readLiveFields(
  keys: ReadonlySet<string>,
  options: LiveOptions,
  source: LiveSource = systemSource(),
): Promise<Map<string, LiveValue>> {
  const values = new Map<string, LiveValue>();

  async function from<T>(fields: Record<string, (read: T) => LiveValue>, read: () => Promise<T | null>): Promise<void> {
    const wanted = Object.entries(fields).filter(([key]) => keys.has(key));
    if (wanted.length === 0) return;
    try {
      const result = await withTimeout(read(), READ_TIMEOUT_MS, () => new Error('live read timed out'));
      for (const [key, toValue] of wanted) values.set(key, result === null ? NOT_AVAILABLE : toValue(result));
    } catch {
      for (const [key] of wanted) values.set(key, UNKNOWN);
    }
  }

  const need: GpuNeed = { usage: keys.has('gpuUsage'), memory: keys.has('gpuMemoryUsed') };
  await Promise.all([
    from<number>({ cpuUsage: (value) => numberValue(value, '%') }, source.cpuUsage),
    from<LaptopBattery>({
      battery: (battery) => (battery.present ? numberValue(battery.percent, '%') : NONE),
      batteryCharging: (battery) => (battery.present
        ? { text: String(battery.charging), variable: String(battery.charging), json: battery.charging }
        : NONE),
    }, source.laptopBattery),
    from<DeviceBattery[]>({
      deviceBatteries: (devices) => listValue(describeDeviceBatteries(devices), devices),
      lowBatteryDevices: (devices) => {
        const names = lowBatteryNames(devices, options.lowBatteryPercent);
        return listValue(names.join('; '), names);
      },
      deviceBatteryList: (devices) => {
        const rows = deviceBatteryRows(devices, options.lowBatteryPercent);
        return listValue(rows.length > 0 ? JSON.stringify(rows) : '', rows);
      },
    }, async () => {
      const nodes = await source.batteryNodes();
      return nodes && mergeDeviceBatteries(nodes);
    }),
    from<GpuStatus[]>({
      gpuUsage: (gpus) => gpuValue(gpus, need, (gpu) => numberValue(gpu.usage, '%')),
      gpuTemp: (gpus) => gpuValue(gpus, need, (gpu) => numberValue(gpu.temperature, '°C')),
      gpuMemoryUsed: (gpus) => gpuValue(gpus, need, gpuMemoryValue),
    }, () => source.gpus(need)),
  ]);
  return values;
}
