import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { orCallStop } from './callStop';
import { ANSWER_LOST_META_KEY, DISPLAY_TEXT_META_KEY, DOCUMENTS_META_KEY, PICTURES_META_KEY, VIDEO_LIST_META_KEY, WIDGETS_META_KEY } from './mcpTypes';
import type { TurnWidget } from '../../shared/widgets/turnWidgets';

const SERVER_VERSION = '1.0.0';

export type ToolServer = Server;

export class ToolResultWithPictures {
  constructor(readonly value: unknown, readonly files: readonly string[]) {}
}

export class ToolResultWithNotes {
  constructor(readonly value: unknown, readonly notes: readonly string[]) {}
}

export class RelayedToolResult {
  constructor(readonly result: CallToolResult, readonly documents: readonly string[] = []) {}
}

export class ToolResultWithDisplayText {
  constructor(readonly value: unknown, readonly displayText: string) {}
}

export class ToolResultWithVideoList {
  constructor(readonly value: unknown, readonly link: string) {}
}

export class ToolResultWithWidgets {
  constructor(readonly value: unknown, readonly widgets: readonly TurnWidget[]) {}
}

export class ToolError extends Error {
  constructor(name: string, message: string, readonly extra: Readonly<Record<string, unknown>> = {}) {
    super(message);
    this.name = name;
  }
}

export class AnswerLostError extends Error {
  override name = 'AnswerLostError';
}

export { ANSWER_LOST_META_KEY };

function notesBlock(notes: readonly string[]): CallToolResult['content'] {
  return notes.length > 0 ? [{ type: 'text', text: notes.join('\n') }] : [];
}

export interface ToolServerSpec {
  name: string;
  tools: Tool[] | (() => Promise<Tool[]>);
  instructions?: string;
  beatMs?: number;
  dispatch: (toolName: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
}

function resultOf(result: unknown): CallToolResult {
  if (result instanceof ToolResultWithWidgets) {
    const inner = resultOf(result.value);
    return result.widgets.length > 0 ? { ...inner, _meta: { ...inner._meta, [WIDGETS_META_KEY]: [...result.widgets] } } : inner;
  }
  if (result instanceof RelayedToolResult) {
    const { _meta: _ignored, ...rest } = result.result;
    return result.documents.length > 0 ? { ...rest, _meta: { [DOCUMENTS_META_KEY]: [...result.documents] } } : rest;
  }
  if (result instanceof ToolResultWithPictures) {
    return {
      content: [{ type: 'text', text: JSON.stringify(result.value) }],
      ...(result.files.length > 0 ? { _meta: { [PICTURES_META_KEY]: [...result.files] } } : {}),
    };
  }
  if (result instanceof ToolResultWithDisplayText) {
    return { content: [{ type: 'text', text: JSON.stringify(result.value) }], _meta: { [DISPLAY_TEXT_META_KEY]: result.displayText } };
  }
  if (result instanceof ToolResultWithVideoList) {
    return { content: [{ type: 'text', text: JSON.stringify(result.value) }], _meta: { [VIDEO_LIST_META_KEY]: result.link } };
  }
  if (result instanceof ToolResultWithNotes) {
    return { content: [...notesBlock(result.notes), { type: 'text', text: JSON.stringify(result.value) }] };
  }
  return { content: [{ type: 'text', text: JSON.stringify(result) }] };
}

export function createToolServer(spec: ToolServerSpec): ToolServer {
  const server = new Server({ name: spec.name, version: SERVER_VERSION }, { capabilities: { tools: {} }, instructions: spec.instructions });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: typeof spec.tools === 'function' ? await spec.tools() : spec.tools }));
  server.setRequestHandler(CallToolRequestSchema, async (req, extra): Promise<CallToolResult> => {
    const args = (req.params.arguments ?? {}) as Record<string, unknown>;
    const progressToken = req.params._meta?.progressToken;
    let progress = 0;
    const beat = spec.beatMs === undefined || progressToken === undefined ? undefined : setInterval(() => {
      progress += 1;
      extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress } }).catch(() => undefined);
    }, spec.beatMs);
    try {
      return resultOf(await spec.dispatch(req.params.name, args, orCallStop(extra.signal)));
    } catch (err) {
      const body = {
        error: err instanceof Error ? err.name : 'Error',
        message: err instanceof Error ? err.message : String(err),
        ...(err instanceof ToolError ? err.extra : {}),
      };
      return {
        content: [{ type: 'text', text: JSON.stringify(body) }],
        isError: true,
        ...(err instanceof AnswerLostError ? { _meta: { [ANSWER_LOST_META_KEY]: true } } : {}),
      };
    } finally {
      clearInterval(beat);
    }
  });
  return server;
}

export interface InProcessConnection {
  client: Client;
  close: () => Promise<void>;
}

export async function connectInProcess(server: ToolServer, clientName: string, clientVersion: string): Promise<InProcessConnection> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: clientName, version: clientVersion });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close().catch(() => undefined);
      await server.close().catch(() => undefined);
    },
  };
}
