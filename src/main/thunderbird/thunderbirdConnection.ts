/**
 * Electron wiring for the Thunderbird connector: where this build keeps the bridge, the variables it
 * needs, and the `/agent` file sandbox as the attachment guard. The MCP registry loads this lazily,
 * the same way it loads the LINE connection.
 */
import * as path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { app } from 'electron';
import { prepareAttachmentCall } from '../mcp/agentAttachmentGuard';
import type { McpCallAccess } from '../mcp/mcpTypes';
import type { CallVerdict } from './attachmentPolicy';
import { bridgeScriptPath, CONNECTION_FILE_ENV, connectBridge, type BridgeConnection } from './bridge';

/**
 * The SDK hands a child process only a short list of variables. ELECTRON_RUN_AS_NODE makes Yobi's own
 * binary run the bridge as plain Node, so no separate Node install is needed; TMPDIR carries macOS's
 * per-account temp folder, which is where the add-on writes its connection file.
 */
function bridgeEnv(): Record<string, string> {
  const env: Record<string, string> = { ELECTRON_RUN_AS_NODE: '1' };
  for (const key of ['TMPDIR', 'TMP', CONNECTION_FILE_ENV]) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

export function connectThunderbirdMcp(clientName: string, clientVersion: string): Promise<BridgeConnection> {
  return connectBridge({
    command: process.execPath,
    script: bridgeScriptPath({
      isPackaged: app.isPackaged,
      resourcesPath: process.resourcesPath,
      devRoot: path.join(__dirname, '../..'),
    }),
    env: bridgeEnv(),
    clientName,
    clientVersion,
  });
}

/** The same rule `file_read` follows, so mailing a file is never a way around the read sandbox. */
export function prepareThunderbirdCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  return prepareAttachmentCall(args, 'attachments', access);
}

/**
 * Attachments Thunderbird saved for a read are moved into the workspace folder under the Mail
 * connector's own rules, so the next tool can open them and the answer can send them.
 */
export async function finishThunderbirdResult(toolName: string, result: CallToolResult): Promise<CallToolResult> {
  const [{ finishThunderbirdCall }, { ATTACHMENT_SAVE_MAX_BYTES, saveMailAttachment }, { agentReadPathFor }] = await Promise.all([
    import('./thunderbirdAttachments'),
    import('../mail/mailConnection'),
    import('../flow/agent/agentSandbox'),
  ]);
  return finishThunderbirdCall(toolName, result, { save: saveMailAttachment, readPathFor: agentReadPathFor, maxBytes: ATTACHMENT_SAVE_MAX_BYTES });
}
