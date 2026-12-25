import { untilAnswered } from '../botChat/partlySent';
import { eitherSignal, waitOutLimit } from '../botChat/rateLimit';

const API_BASE = 'https://discord.com/api/v10';
const USER_AGENT = 'DiscordBot (https://github.com/WellWells/yobi, 1)';
const MAX_RATE_LIMIT_RETRIES = 3;
const MAX_RATE_LIMIT_WAIT_MS = 30_000;

export class DiscordApiError extends Error {
  constructor(readonly status: number, readonly code: number | undefined, message: string) {
    super(`Discord API ${status}${code !== undefined ? ` (${code})` : ''}: ${message}`);
    this.name = 'DiscordApiError';
  }
}

export interface DiscordUser {
  id: string;
  username: string;
  global_name?: string | null;
  bot?: boolean;
}

export interface DiscordChannel {
  id: string;
  type: number;
  name?: string;
  guild_id?: string;
}

export interface DiscordButton {
  type: 2;
  style: 1 | 2 | 5;
  label: string;
  custom_id?: string;
  url?: string;
  disabled?: boolean;
}

export interface DiscordActionRow {
  type: 1;
  components: DiscordButton[];
}

export interface DiscordMessagePayload {
  content?: string;
  components?: DiscordActionRow[];
  message_reference?: { message_id: string; fail_if_not_exists: false };
  allowed_mentions?: { parse: never[]; replied_user?: boolean };
}

export interface DiscordFile {
  mime?: string;
  name: string;
  data: Uint8Array;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string | FormData; signal?: AbortSignal }) => Promise<Response>;

export interface DiscordRest {
  getMe(): Promise<DiscordUser>;
  registerImageCommand?: (applicationId: string, description: string) => Promise<boolean>;
  getChannel(channelId: string): Promise<DiscordChannel>;
  getGuildName(guildId: string): Promise<string>;
  openDm(userId: string, signal?: AbortSignal): Promise<string>;
  sendMessage(channelId: string, payload: DiscordMessagePayload, signal?: AbortSignal): Promise<{ id: string }>;
  sendFiles(channelId: string, payload: DiscordMessagePayload, files: readonly DiscordFile[], signal?: AbortSignal): Promise<{ id: string }>;
  editMessage(channelId: string, messageId: string, payload: DiscordMessagePayload): Promise<void>;
  deleteMessage(channelId: string, messageId: string): Promise<void>;
  triggerTyping(channelId: string): Promise<void>;
  answerInteraction(
    id: string,
    token: string,
    response: { type: 6 } | { type: 7; data: DiscordMessagePayload } | { type: 4; data: { content: string; flags: 64 } },
  ): Promise<void>;
}

const SUPPRESS_EMBEDS = 1 << 2;
const NO_PINGS = { parse: [] as never[], replied_user: false };

export function createDiscordRest(token: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, stopped?: AbortSignal): DiscordRest {
  const dmChannels = new Map<string, string>();

  async function request<T>(method: string, path: string, body?: unknown, signal = stopped, attempt = 0): Promise<T> {
    signal?.throwIfAborted();
    const headers: Record<string, string> = { Authorization: `Bot ${token}`, 'User-Agent': USER_AGENT };
    let payload: string | FormData | undefined;
    if (body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await untilAnswered(fetchImpl(`${API_BASE}${path}`, {
      method, headers, ...(payload !== undefined ? { body: payload } : {}), ...(signal ? { signal } : {}),
    }), signal);
    if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const data = await res.json().catch(() => ({})) as { retry_after?: number };
      const waitMs = Math.min(Math.max(Number(data.retry_after ?? 1), 0.05) * 1_000, MAX_RATE_LIMIT_WAIT_MS);
      await waitOutLimit(waitMs, signal);
      return request<T>(method, path, body, signal, attempt + 1);
    }
    if (res.status === 204) return undefined as T;
    const text = await untilAnswered(res.text(), signal);
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    if (!res.ok) {
      const error = (data ?? {}) as { code?: number; message?: string };
      throw new DiscordApiError(res.status, error.code, error.message ?? res.statusText);
    }
    return data as T;
  }

  const asSent = (payload: DiscordMessagePayload): DiscordMessagePayload & { flags: number } =>
    ({ allowed_mentions: NO_PINGS, ...payload, flags: SUPPRESS_EMBEDS });

  return {
    registerImageCommand: async (applicationId, description) => {
      const path = `/applications/${encodeURIComponent(applicationId)}/commands`;
      const commands = await request<Array<{ name: string }>>('GET', path);
      if (!Array.isArray(commands) || commands.some((item) => item.name === 'image')) return false;
      await request('POST', path, {
        type: 1, name: 'image', description,
        options: [
          { name: 'options', type: 3, description: 'compress 500KB | resize 1200x800 | convert webp | formats' },
          { name: 'file', type: 11, description },
        ],
      });
      return true;
    },
    getMe: () => request<DiscordUser>('GET', '/users/@me'),
    getChannel: (channelId) => request<DiscordChannel>('GET', `/channels/${encodeURIComponent(channelId)}`),
    getGuildName: async (guildId) => (await request<{ name?: string }>('GET', `/guilds/${encodeURIComponent(guildId)}`)).name ?? '',
    openDm: async (userId, signal) => {
      const known = dmChannels.get(userId);
      if (known) return known;
      const channel = await request<DiscordChannel>('POST', '/users/@me/channels', { recipient_id: userId }, eitherSignal(stopped, signal));
      dmChannels.set(userId, channel.id);
      return channel.id;
    },
    sendMessage: (channelId, payload, signal) =>
      request<{ id: string }>('POST', `/channels/${encodeURIComponent(channelId)}/messages`, asSent(payload), eitherSignal(stopped, signal)),
    sendFiles: (channelId, payload, files, signal) => {
      const form = new FormData();
      form.append('payload_json', JSON.stringify({
        ...asSent(payload),
        attachments: files.map((file, index) => ({ id: index, filename: file.name })),
      }));
      files.forEach((file, index) => {
        form.append(`files[${index}]`, new Blob([file.data as BlobPart], { type: file.mime ?? 'application/octet-stream' }), file.name);
      });
      return request<{ id: string }>('POST', `/channels/${encodeURIComponent(channelId)}/messages`, form, eitherSignal(stopped, signal));
    },
    editMessage: async (channelId, messageId, payload) => {
      await request('PATCH', `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`, payload);
    },
    deleteMessage: async (channelId, messageId) => {
      await request('DELETE', `/channels/${encodeURIComponent(channelId)}/messages/${encodeURIComponent(messageId)}`);
    },
    triggerTyping: async (channelId) => {
      await request('POST', `/channels/${encodeURIComponent(channelId)}/typing`);
    },
    answerInteraction: async (id, interactionToken, response) => {
      await request('POST', `/interactions/${encodeURIComponent(id)}/${encodeURIComponent(interactionToken)}/callback`, response);
    },
  };
}
