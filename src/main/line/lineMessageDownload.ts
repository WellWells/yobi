import { LineError } from './errors';
import { runDownload, type DownloadDeps } from './lineDownload';
import type { DownloadResult } from './lineMediaRows';
import { targetMessage } from './lineSendReply';
import type { LineReader } from './reader';

export interface MessageDownloadRequest {
  chatId: string;
  id: string;
  dir: string;
  fileName: string;
  maxBytes: number;
  tokens: () => Promise<string[]>;
}

export type MessageDownloadDeps = Omit<DownloadDeps, 'tokens' | 'dir' | 'record' | 'maxBytes' | 'fileName'>;

export async function downloadChatMessage(reader: LineReader, req: MessageDownloadRequest, deps: MessageDownloadDeps): Promise<DownloadResult> {
  targetMessage(reader, req.chatId, req.id, 'id', 'downloaded');
  const [result] = await runDownload(reader.mediaSource(), { chat: '', id: req.id, sinceTs: 0, untilTs: 0, limit: 1, media: true }, {
    ...deps,
    tokens: req.tokens,
    dir: req.dir,
    record: async () => {},
    maxBytes: req.maxBytes,
    fileName: () => req.fileName,
  });
  if (!result) throw new LineError('INVALID_ARGUMENT', `no message with id: ${req.id}`);
  return result;
}
