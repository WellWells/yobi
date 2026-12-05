import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { bilibiliVideoRef } from '../../shared/linkSites/rows';
import { localIso } from '../x/xMcpServer';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';

export const BILIBILI_SERVER_NAME = 'bilibili';

export interface BilibiliVideoRead {
  title: string;
  owner: string;
  pubdate: number;
  durationS: number;
  desc: string;
  link: string;
  signedIn: boolean | null;
  subtitles: { language: string; ai: boolean; text: string } | null;
}

export interface BilibiliServiceLike {
  read: (url: string, signal?: AbortSignal) => Promise<BilibiliVideoRead>;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export const BILIBILI_TOOLS: Tool[] = [
  {
    name: 'bilibili_video',
    description:
      'Read one bilibili video: title, uploader, time, length, description and its subtitles as text (a person\'s Chinese subtitles first, then bilibili\'s machine ones). Takes www.bilibili.com/video/<BV or av id> (with ?p=N for a later part) or a b23.tv share link. bilibili gives subtitles only to a signed-in account: signed out, subtitles is null.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The video URL (https://www.bilibili.com/video/BV…/ or https://b23.tv/<code>)' },
      },
      required: ['url'],
    },
    annotations: { title: 'Read a bilibili video', ...READ_ONLY },
  },
];

function subtitlesNote(video: BilibiliVideoRead): string | undefined {
  if (video.subtitles) return undefined;
  if (video.signedIn === false) return 'Not signed in to bilibili in Yobi, and bilibili gives subtitles only to a signed-in account.';
  if (video.signedIn === null) return 'bilibili did not answer with the subtitle list.';
  return 'This video has no subtitles.';
}

async function dispatch(
  service: BilibiliServiceLike,
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  if (name !== 'bilibili_video') throw new Error(`Unknown tool: ${name}`);
  const raw = typeof args.url === 'string' ? args.url.trim() : '';
  const ref = bilibiliVideoRef(raw);
  if (!ref) {
    throw new Error(`Not a bilibili video URL: '${raw}'. Expected https://www.bilibili.com/video/<BV or av id>/ or a b23.tv share link; series episodes, courses and live rooms are not read.`);
  }
  const video = await service.read(ref.url, signal);
  const note = subtitlesNote(video);
  return {
    video: {
      title: video.title,
      uploader: video.owner,
      time: video.pubdate ? localIso(video.pubdate * 1_000) : '',
      duration_seconds: video.durationS,
      description: video.desc,
      link: video.link,
    },
    subtitles: video.subtitles
      ? { language: video.subtitles.language, machine_generated: video.subtitles.ai, text: video.subtitles.text }
      : null,
    ...(note ? { subtitles_note: note } : {}),
  };
}

export function createBilibiliMcpServer(service: BilibiliServiceLike): ToolServer {
  return createToolServer({
    name: BILIBILI_SERVER_NAME,
    tools: BILIBILI_TOOLS,
    dispatch: (name, args, signal) => dispatch(service, name, args, signal),
  });
}
