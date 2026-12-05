import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { THUNDERBIRD_UNAVAILABLE_ERROR } from '../../shared/builtinConnectors';

export const CONNECTION_FILE_ENV = 'THUNDERBIRD_MCP_CONNECTION_FILE';

const BRIDGE_SEGMENTS = ['node_modules', 'thunderbird-mcp', 'mcp-bridge.cjs'] as const;

const THUNDERBIRD_MISSING = 'Is Thunderbird running';

export interface BridgeLocation {
  isPackaged: boolean;
  resourcesPath: string;
  devRoot: string;
}

export function bridgeScriptPath(location: BridgeLocation): string {
  return location.isPackaged
    ? path.join(location.resourcesPath, 'app.asar.unpacked', ...BRIDGE_SEGMENTS)
    : path.join(location.devRoot, ...BRIDGE_SEGMENTS);
}

export function connectionFilePath(env: NodeJS.ProcessEnv = process.env, tmpdir: string = os.tmpdir()): string {
  return env[CONNECTION_FILE_ENV]?.trim() || path.join(tmpdir, 'thunderbird-mcp', 'connection.json');
}

export function connectionFileFingerprint(file: string = connectionFilePath()): string | null {
  try {
    const stat = fs.statSync(file);
    return stat.isFile() ? String(stat.mtimeMs) : null;
  } catch {
    return null;
  }
}

export interface BridgeOptions {
  command: string;
  script: string;
  env?: Record<string, string>;
  clientName: string;
  clientVersion: string;
}

export interface BridgeConnection {
  client: Client;
  close: () => Promise<void>;
}

export async function connectBridge(options: BridgeOptions): Promise<BridgeConnection> {
  const transport = new StdioClientTransport({ command: options.command, args: [options.script], env: options.env });
  const client = new Client({ name: options.clientName, version: options.clientVersion });
  const close = async (): Promise<void> => {
    await client.close().catch(() => undefined);
  };
  await client.connect(transport);
  try {
    await client.listTools();
  } catch (err) {
    await close();
    const message = err instanceof Error ? err.message : String(err);
    throw message.includes(THUNDERBIRD_MISSING) ? new Error(THUNDERBIRD_UNAVAILABLE_ERROR) : err;
  }
  return { client, close };
}
