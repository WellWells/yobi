import { createDeliveredOnce } from '../botChat/deliveredOnce';
import { openBotWebSocket, type BotWebSocket, type BotWebSocketFactory } from '../botChat/webSocket';

const MAX_BACKOFF_MS = 60_000;

export interface SlackEnvelope {
  envelopeId: string;
  type: string;
  payload: unknown;
  retried: boolean;
}

export interface SlackSocketOptions {
  openUrl: () => Promise<string>;
  isFatal: (err: unknown) => boolean;
  onEnvelope: (envelope: SlackEnvelope) => void;
  onConnected: () => void;
  onFatal: (err: unknown) => void;
  onLog: (message: string) => void;
  socketFactory?: BotWebSocketFactory;
}

export class SlackSocketMode {
  private socket: BotWebSocket | null = null;
  private stopped = true;
  private backoffMs = 1_000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly delivered = createDeliveredOnce();

  constructor(private readonly options: SlackSocketOptions) {}

  start(): void {
    this.stopped = false;
    void this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const socket = this.socket;
    this.socket = null;
    try {
      socket?.close(1000, 'stopped');
    } catch {
    }
  }

  private async connect(): Promise<void> {
    if (this.stopped) return;
    let url: string;
    try {
      url = await this.options.openUrl();
    } catch (err: unknown) {
      if (this.options.isFatal(err)) {
        this.stopped = true;
        this.options.onFatal(err);
        return;
      }
      this.options.onLog(`[slack] could not open Socket Mode: ${err instanceof Error ? err.message : String(err)}`);
      this.scheduleReconnect();
      return;
    }
    if (this.stopped) return;
    const socket = (this.options.socketFactory ?? openBotWebSocket)(url);
    this.socket = socket;
    socket.onmessage = (event) => {
      if (this.socket === socket) this.handleMessage(socket, event.data);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.stopped) return;
      this.options.onLog(`[slack] Socket Mode closed (${event.code}) — reconnecting`);
      this.scheduleReconnect();
    };
    socket.onerror = () => {
    };
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const wait = this.backoffMs;
    this.backoffMs = Math.min(this.backoffMs * 2, MAX_BACKOFF_MS);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, wait);
  }

  private refresh(socket: BotWebSocket): void {
    if (this.socket === socket) this.socket = null;
    try {
      socket.close(1000, 'refresh');
    } catch {
    }
    this.backoffMs = 1_000;
    void this.connect();
  }

  private handleMessage(socket: BotWebSocket, raw: unknown): void {
    let message: { type?: string; envelope_id?: string; payload?: unknown; retry_attempt?: number; reason?: string };
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : String(raw)) as typeof message;
    } catch {
      return;
    }
    if (message.type === 'hello') {
      this.backoffMs = 1_000;
      this.options.onConnected();
      return;
    }
    if (message.type === 'disconnect') {
      this.options.onLog(`[slack] Slack asked to reconnect (${message.reason ?? 'no reason'})`);
      this.refresh(socket);
      return;
    }
    if (!message.envelope_id) return;
    try {
      socket.send(JSON.stringify({ envelope_id: message.envelope_id }));
    } catch (err: unknown) {
      this.options.onLog(`[slack] acknowledge failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (this.delivered((message.payload as { event_id?: string } | undefined)?.event_id)) {
      this.options.onLog('[slack] an event was delivered again — already done');
      return;
    }
    try {
      this.options.onEnvelope({
        envelopeId: message.envelope_id,
        type: message.type ?? '',
        payload: message.payload,
        retried: (message.retry_attempt ?? 0) > 0,
      });
    } catch (err: unknown) {
      this.options.onLog(`[slack] ${message.type ?? 'envelope'} handler failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
