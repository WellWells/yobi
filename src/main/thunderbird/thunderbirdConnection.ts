import * as path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { app } from 'electron';
import { prepareAttachmentCall } from '../mcp/agentAttachmentGuard';
import type { McpCallAccess } from '../mcp/mcpTypes';
import type { CallVerdict } from './attachmentPolicy';
import { bridgeScriptPath, CONNECTION_FILE_ENV, connectBridge, type BridgeConnection } from './bridge';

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

export function prepareThunderbirdCall(args: Record<string, unknown>, access: McpCallAccess = {}): Promise<CallVerdict> {
  return prepareAttachmentCall(args, 'attachments', access);
}

export async function finishThunderbirdResult(toolName: string, result: CallToolResult): Promise<CallToolResult> {
  const [{ finishThunderbirdCall }, { ATTACHMENT_SAVE_MAX_BYTES, saveMailAttachment }, { agentReadPathFor }] = await Promise.all([
    import('./thunderbirdAttachments'),
    import('../mail/mailConnection'),
    import('../flow/agent/agentSandbox'),
  ]);
  return finishThunderbirdCall(toolName, result, { save: saveMailAttachment, readPathFor: agentReadPathFor, maxBytes: ATTACHMENT_SAVE_MAX_BYTES });
}
