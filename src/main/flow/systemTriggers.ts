import { powerMonitor } from 'electron';
import type { SystemEvent, SystemOccurrence } from '../../shared/types';
import { systemEventMatches, systemEventSupported } from '../../shared/flowSystemEvents';
import { sendLog } from '../helpers';

export const SYSTEM_EVENT_DELAY_MS: Readonly<Record<SystemOccurrence, number>> = {
  startup: 10_000,
  resume: 10_000,
  unlock: 2_000,
  lock: 2_000,
};

export class SystemTriggers {
  private listeners = new Map<string, Set<SystemEvent>>();
  private timers = new Set<NodeJS.Timeout>();
  private subscribed = false;

  constructor(
    private readonly fire: (flowId: string, occurrence: SystemOccurrence) => void,
    private readonly platform: string = process.platform,
  ) {}

  add(flowId: string, flowName: string, event: SystemEvent): void {
    if (!systemEventSupported(event, this.platform)) {
      sendLog(`⚠️ [Flow] "${flowName}" waits for "${event}", which this system does not report — never runs here`);
      return;
    }
    this.subscribe();
    const events = this.listeners.get(flowId) ?? new Set<SystemEvent>();
    events.add(event);
    this.listeners.set(flowId, events);
  }

  remove(flowId: string): void {
    this.listeners.delete(flowId);
  }

  clear(): void {
    this.listeners.clear();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  emit(occurrence: SystemOccurrence): void {
    for (const [flowId, events] of this.listeners) {
      if (!waitsFor(events, occurrence)) continue;
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        const still = this.listeners.get(flowId);
        if (still && waitsFor(still, occurrence)) this.fire(flowId, occurrence);
      }, SYSTEM_EVENT_DELAY_MS[occurrence]);
      timer.unref?.();
      this.timers.add(timer);
    }
  }

  private subscribe(): void {
    if (this.subscribed) return;
    this.subscribed = true;
    powerMonitor.on('resume', () => this.onPowerEvent('resume'));
    powerMonitor.on('unlock-screen', () => this.onPowerEvent('unlock'));
    powerMonitor.on('lock-screen', () => this.onPowerEvent('lock'));
  }

  private onPowerEvent(occurrence: SystemOccurrence): void {
    sendLog(`🖥️ [Flow] System event: ${occurrence}`);
    this.emit(occurrence);
  }
}

function waitsFor(events: ReadonlySet<SystemEvent>, occurrence: SystemOccurrence): boolean {
  for (const event of events) if (systemEventMatches(event, occurrence)) return true;
  return false;
}
