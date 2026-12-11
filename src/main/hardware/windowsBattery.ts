import type { BatteryNode, LaptopBattery } from './deviceBattery';
import { nativeBuffer, requireHardwareApi, type HardwareApi } from './windowsNative';

const PRESENT_DEVICES = 0x100;
const PROPERTY_BYTES = 1_024;

const CHARGING = 8;
const NO_BATTERY = 128;
const UNREADABLE = 255;

function propertyKey(guid: string, id: number): Buffer {
  const digits = guid.replace(/-/g, '');
  const key = nativeBuffer(20);
  key.writeUInt32LE(Number.parseInt(digits.slice(0, 8), 16), 0);
  key.writeUInt16LE(Number.parseInt(digits.slice(8, 12), 16), 4);
  key.writeUInt16LE(Number.parseInt(digits.slice(12, 16), 16), 6);
  Buffer.from(digits.slice(16), 'hex').copy(key, 8);
  key.writeUInt32LE(id, 16);
  return key;
}

const BATTERY_LEVEL = propertyKey('104EA319-6EE2-4701-BD47-8DDBF425BBE5', 2);
const CONNECTED = propertyKey('83DA6326-97A6-4088-9453-A1923F573B29', 15);
const CONTAINER = propertyKey('8C7ED206-3F8A-4827-B3AB-AE9E1FAEFC6C', 2);
const NAME = propertyKey('B725F130-47EF-101A-A5F1-02608C9EEBAC', 10);

const NO_CONTAINER = `${'0'.repeat(16)}${'f'.repeat(16)}`;
const DEVICE_NODE = /^BTH(?:LE|ENUM)\\Dev_/i;

function presentDeviceIds(api: HardwareApi): string[] {
  const length = [0];
  if (api.deviceIdListSize(length, null, PRESENT_DEVICES) !== 0) throw new Error('listing the devices failed');
  const list = nativeBuffer(length[0] * 2);
  if (api.deviceIdList(null, list, length[0], PRESENT_DEVICES) !== 0) throw new Error('listing the devices failed');
  return list.toString('utf16le').split('\0').filter(Boolean);
}

function property(api: HardwareApi, device: number, key: Buffer): Buffer | null {
  const size = [PROPERTY_BYTES];
  const value = nativeBuffer(PROPERTY_BYTES);
  return api.deviceProperty(device, key, [0], value, size, 0) === 0 && size[0] > 0 ? value.subarray(0, size[0]) : null;
}

export async function readWindowsBatteryNodes(): Promise<BatteryNode[]> {
  const api = await requireHardwareApi();
  const nodes: BatteryNode[] = [];
  for (const id of presentDeviceIds(api)) {
    const device = [0];
    if (api.locateDevice(device, id, 0) !== 0) continue;
    const level = property(api, device[0], BATTERY_LEVEL);
    if (!level && !DEVICE_NODE.test(id)) continue;
    const connected = property(api, device[0], CONNECTED);
    const container = property(api, device[0], CONTAINER)?.toString('hex') ?? '';
    nodes.push({
      id,
      container: container === NO_CONTAINER ? '' : container,
      name: property(api, device[0], NAME)?.toString('utf16le').split('\0')[0] ?? '',
      percent: level ? level[0] : null,
      connected: connected ? connected[0] !== 0 : null,
    });
  }
  return nodes;
}

export async function readWindowsLaptopBattery(): Promise<LaptopBattery> {
  const api = await requireHardwareApi();
  const status = nativeBuffer(12);
  if (api.systemPowerStatus(status) === 0) throw new Error('reading the power status failed');
  const flag = status[1];
  const percent = status[2];
  if (flag === UNREADABLE) throw new Error('the battery state is unknown');
  return {
    present: (flag & NO_BATTERY) === 0,
    percent: percent === UNREADABLE ? null : percent,
    charging: (flag & CHARGING) !== 0,
  };
}
