import { setTimeout as sleep } from 'node:timers/promises';
import { combineGpus, USAGE_SAMPLE_MS, type CounterRow, type GpuAdapter, type GpuNeed, type GpuStatus } from './gpuStatus';
import { nativeBuffer, requireHardwareApi, type HardwareApi } from './windowsNative';

const MAX_ADAPTERS = 32;
const ADAPTER_INFO_BYTES = 20;

const SEGMENT_SIZE = { type: 3, bytes: 24 } as const;
const REGISTRY_INFO = { type: 8, bytes: 2_080 } as const;
const ADAPTER_TYPE = { type: 15, bytes: 4 } as const;
const PERF_DATA = { type: 62, bytes: 64 } as const;

const RENDERS = 1 << 0;
const SOFTWARE = 1 << 2;
const INDIRECT_DISPLAY = 1 << 6;

const NAME_BYTES = 520;
const TEMPERATURE_OFFSET = 56;

const USAGE_COUNTER = '\\GPU Engine(*)\\Utilization Percentage';
const MEMORY_COUNTER = '\\GPU Adapter Memory(*)\\Dedicated Usage';
const COUNTER_FORMAT = 0x8200;
const COUNTER_ITEM_BYTES = 24;
const MAX_VALID_STATUS = 1;

function hex(value: number): string {
  return `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
}

async function query(api: HardwareApi, handle: number, info: { type: number; bytes: number }): Promise<Buffer | null> {
  const data = nativeBuffer(info.bytes);
  const request = nativeBuffer(24);
  request.writeUInt32LE(handle, 0);
  request.writeUInt32LE(info.type, 4);
  request.writeBigUInt64LE(api.addressOf(data), 8);
  request.writeUInt32LE(info.bytes, 16);
  return (await api.queryAdapterInfo(request)) === 0 ? data : null;
}

async function describeAdapter(api: HardwareApi, handle: number, luid: string): Promise<GpuAdapter> {
  const [registry, segments, kind, perf] = [
    await query(api, handle, REGISTRY_INFO),
    await query(api, handle, SEGMENT_SIZE),
    await query(api, handle, ADAPTER_TYPE),
    await query(api, handle, PERF_DATA),
  ];
  const bits = kind?.readUInt32LE(0) ?? 0;
  return {
    luid,
    name: registry?.subarray(0, NAME_BYTES).toString('utf16le').split('\0')[0].trim() ?? '',
    physical: (bits & RENDERS) !== 0 && (bits & (SOFTWARE | INDIRECT_DISPLAY)) === 0,
    memoryTotal: segments ? Number(segments.readBigUInt64LE(0)) : 0,
    temperature: perf ? perf.readUInt32LE(TEMPERATURE_OFFSET) / 10 : null,
  };
}

async function readAdapters(api: HardwareApi): Promise<GpuAdapter[]> {
  const list = nativeBuffer(ADAPTER_INFO_BYTES * MAX_ADAPTERS);
  const request = nativeBuffer(16);
  request.writeUInt32LE(MAX_ADAPTERS, 0);
  request.writeBigUInt64LE(api.addressOf(list), 8);
  const status = await api.enumAdapters(request);
  if (status !== 0) throw new Error(`listing the graphics adapters failed (${hex(status)})`);
  const count = request.readUInt32LE(0);
  const adapters: GpuAdapter[] = [];
  try {
    for (let i = 0; i < count; i++) {
      const at = i * ADAPTER_INFO_BYTES;
      const luid = `luid_${hex(list.readUInt32LE(at + 8))}_${hex(list.readUInt32LE(at + 4))}`;
      adapters.push(await describeAdapter(api, list.readUInt32LE(at), luid));
    }
  } finally {
    for (let i = 0; i < count; i++) {
      const handle = nativeBuffer(4);
      handle.writeUInt32LE(list.readUInt32LE(i * ADAPTER_INFO_BYTES), 0);
      await api.closeAdapter(handle);
    }
  }
  return adapters;
}

async function counterRows(api: HardwareApi, counter: unknown): Promise<CounterRow[] | null> {
  const size = [0];
  const count = [0];
  await api.pdhFormattedArray(counter, COUNTER_FORMAT, size, count, null);
  if (!size[0]) return null;
  const buffer = nativeBuffer(size[0]);
  if ((await api.pdhFormattedArray(counter, COUNTER_FORMAT, size, count, buffer)) !== 0) return null;
  const base = api.addressOf(buffer);
  const rows: CounterRow[] = [];
  for (let i = 0; i < count[0]; i++) {
    const at = i * COUNTER_ITEM_BYTES;
    if (buffer.readUInt32LE(at + 8) > MAX_VALID_STATUS) continue;
    const start = Number(buffer.readBigUInt64LE(at) - base);
    let end = start;
    while (end + 1 < buffer.length && buffer.readUInt16LE(end) !== 0) end += 2;
    rows.push([buffer.toString('utf16le', start, end), buffer.readDoubleLE(at + 16)]);
  }
  return rows;
}

async function readCounters(api: HardwareApi, need: GpuNeed): Promise<{ usage: CounterRow[] | null; memory: CounterRow[] | null }> {
  if (!need.usage && !need.memory) return { usage: null, memory: null };
  const handle: unknown[] = [0];
  if ((await api.pdhOpenQuery(null, 0, handle)) !== 0) return { usage: null, memory: null };
  try {
    const add = async (wanted: boolean, path: string): Promise<unknown> => {
      const counter: unknown[] = [0];
      return wanted && (await api.pdhAddEnglishCounter(handle[0], path, 0, counter)) === 0 ? counter[0] : null;
    };
    const usage = await add(need.usage, USAGE_COUNTER);
    const memory = await add(need.memory, MEMORY_COUNTER);
    await api.pdhCollect(handle[0]);
    if (usage !== null) {
      await sleep(USAGE_SAMPLE_MS);
      await api.pdhCollect(handle[0]);
    }
    return {
      usage: usage === null ? null : await counterRows(api, usage),
      memory: memory === null ? null : await counterRows(api, memory),
    };
  } finally {
    await api.pdhCloseQuery(handle[0]);
  }
}

export async function readWindowsGpus(need: GpuNeed): Promise<GpuStatus[]> {
  const api = await requireHardwareApi();
  const [adapters, counters] = await Promise.all([readAdapters(api), readCounters(api, need)]);
  return combineGpus(adapters, counters.usage, counters.memory);
}
