import { HIDDEN_SHELL_CHARACTER } from '../../shared/shellHiddenCharacter';

export interface BatteryNode {
  id: string;
  container: string;
  name: string;
  percent: number | null;
  connected: boolean | null;
}

export interface DeviceBattery {
  name: string;
  percent: number;
  connected: boolean;
}

export interface LaptopBattery {
  present: boolean;
  percent: number | null;
  charging: boolean;
}

const DEVICE_NODE = /^BTH(?:LE|ENUM)\\Dev_/i;
const LOW_ENERGY_NODE = /^BTHLE/i;
const UNNAMED = 'Bluetooth device';
const HIDDEN = new RegExp(HIDDEN_SHELL_CHARACTER.source, 'gu');

function cleanName(raw: string): string {
  return raw.replace(HIDDEN, '').replace(/;/g, ',').replace(/\s+/g, ' ').trim();
}

function byName(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

interface Reading extends DeviceBattery {
  lowEnergy: boolean;
}

function readingOf(node: BatteryNode, percent: number, group: readonly BatteryNode[]): Reading {
  const lowEnergy = LOW_ENERGY_NODE.test(node.id);
  const owner = DEVICE_NODE.test(node.id)
    ? node
    : group.find((other) => DEVICE_NODE.test(other.id) && LOW_ENERGY_NODE.test(other.id) === lowEnergy) ?? node;
  return {
    name: cleanName(owner.name) || cleanName(node.name) || UNNAMED,
    percent,
    connected: owner.connected ?? true,
    lowEnergy,
  };
}

export function mergeDeviceBatteries(nodes: readonly BatteryNode[]): DeviceBattery[] {
  const groups = new Map<string, BatteryNode[]>();
  for (const node of nodes) {
    const key = node.container || node.id;
    const group = groups.get(key);
    if (group) group.push(node);
    else groups.set(key, [node]);
  }
  const devices: DeviceBattery[] = [];
  for (const group of groups.values()) {
    const readings = group.flatMap((node) => (
      node.percent !== null && node.percent >= 0 && node.percent <= 100 ? [readingOf(node, node.percent, group)] : []
    ));
    readings.sort((a, b) => Number(b.connected) - Number(a.connected) || Number(b.lowEnergy) - Number(a.lowEnergy));
    const best = readings[0];
    if (best) devices.push({ name: best.name, percent: best.percent, connected: best.connected });
  }
  return devices.sort((a, b) => Number(b.connected) - Number(a.connected) || byName(a.name, b.name));
}

export function describeDeviceBatteries(devices: readonly DeviceBattery[]): string {
  return devices
    .map((device) => `${device.name} ${device.percent}%${device.connected ? '' : ' (not connected, last known)'}`)
    .join('; ');
}

export function lowBatteryNames(devices: readonly DeviceBattery[], threshold: number): string[] {
  return devices
    .filter((device) => device.connected && device.percent <= threshold)
    .map((device) => device.name)
    .sort(byName);
}

export interface DeviceBatteryRow {
  name: string;
  percent: number;
  state: 'low' | 'ok';
}

export function deviceBatteryRows(devices: readonly DeviceBattery[], threshold: number): DeviceBatteryRow[] {
  const lowest = new Map<string, number>();
  for (const { name, percent, connected } of devices) {
    if (connected) lowest.set(name, Math.min(percent, lowest.get(name) ?? percent));
  }
  return [...lowest]
    .map(([name, percent]): DeviceBatteryRow => ({ name, percent, state: percent <= threshold ? 'low' : 'ok' }))
    .sort((a, b) => byName(a.name, b.name));
}
