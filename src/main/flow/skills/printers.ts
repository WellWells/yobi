import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { systemInfo } from '../../hardware/systemInfo';

const execFileAsync = promisify(execFile);

export interface PrinterEntry {
  name: string;
  port: string;
  isDefault: boolean;
}

const PRINTERS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Printers';
const CONNECTIONS_KEY = 'HKCU\\Printers\\Connections';
const WINDOWS_DEVICE_KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows';

export function parsePrinterPorts(stdout: string): Array<{ name: string; port: string }> {
  const printers: Array<{ name: string; port: string }> = [];
  const prefix = `${PRINTERS_KEY.replace(/^HKLM/, 'HKEY_LOCAL_MACHINE')}\\`.toUpperCase();
  let current: { name: string; port: string } | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.toUpperCase().startsWith(prefix)) {
      current = { name: line.slice(prefix.length).trim(), port: '' };
      if (current.name && !current.name.includes('\\')) printers.push(current);
      continue;
    }
    const port = /^\s+Port {4}REG_\w+ {4}(.*)$/.exec(line);
    if (port && current) current.port = port[1].trim();
  }
  return printers;
}

export function parsePrinterConnections(stdout: string): string[] {
  const names: string[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const match = /\\Connections\\,,([^,]+),(.+)$/i.exec(line.trim());
    if (match) names.push(`\\\\${match[1]}\\${match[2]}`);
  }
  return names;
}

export function parseDefaultPrinter(stdout: string): string {
  const match = /^\s+Device {4}REG_\w+ {4}(.*)$/m.exec(stdout);
  if (!match) return '';
  const value = match[1].trim();
  const cut = value.indexOf(',');
  return (cut >= 0 ? value.slice(0, cut) : value).trim();
}

export function formatPrinters(printers: readonly PrinterEntry[]): string {
  if (printers.length === 0) return 'none';
  return printers
    .map((printer) => {
      const notes = [printer.isDefault ? 'default' : '', printer.port ? `port ${printer.port}` : ''].filter(Boolean);
      return notes.length > 0 ? `${printer.name} (${notes.join(', ')})` : printer.name;
    })
    .join('; ');
}

async function regQuery(args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('reg.exe', ['query', ...args], { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    return stdout;
  } catch {
    return '';
  }
}

async function readWindowsPrinters(): Promise<PrinterEntry[]> {
  const [ports, connections, device] = await Promise.all([
    regQuery([PRINTERS_KEY, '/s', '/v', 'Port']),
    regQuery([CONNECTIONS_KEY]),
    regQuery([WINDOWS_DEVICE_KEY, '/v', 'Device']),
  ]);
  const defaultName = parseDefaultPrinter(device);
  const local = parsePrinterPorts(ports);
  const known = new Set(local.map((printer) => printer.name.toLowerCase()));
  const shared = parsePrinterConnections(connections)
    .filter((name) => !known.has(name.toLowerCase()))
    .map((name) => ({ name, port: '' }));
  return [...local, ...shared].map((printer) => ({
    ...printer,
    isDefault: Boolean(defaultName) && printer.name.toLowerCase() === defaultName.toLowerCase(),
  }));
}

async function readSiPrinters(): Promise<PrinterEntry[]> {
  const list = await (await systemInfo()).printer();
  return list
    .filter((printer) => printer.name)
    .map((printer) => ({ name: printer.name, port: printer.uri ?? '', isDefault: printer.default === true }));
}

export async function readPrinters(): Promise<string> {
  const printers = process.platform === 'win32' ? await readWindowsPrinters() : await readSiPrinters();
  return formatPrinters(printers);
}
