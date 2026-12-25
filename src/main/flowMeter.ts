import type { MetricOutcome, SkillType } from '../shared/types';
import type { FlowStepOutcome } from '../shared/flowMetrics';

export interface FlowStepEvent {
  flowId: string;
  stepId: string;
  type: SkillType;
  outcome: FlowStepOutcome;
  durationMs: number;
  error?: string;
}

export interface FlowRunEvent {
  flowId: string;
  outcome: MetricOutcome;
  degraded: boolean;
  at: string;
  message?: string;
}

export interface FlowTokenEvent {
  flowId: string;
  input: number;
  output: number;
}

export interface FlowManualEvent {
  flowId: string;
  at: Date;
}

export interface FlowMeterSinks {
  onStep: (event: FlowStepEvent) => void;
  onRun: (event: FlowRunEvent) => void;
  onTokens: (event: FlowTokenEvent) => void;
  onManual: (event: FlowManualEvent) => void;
}

let sinks: FlowMeterSinks | null = null;

export function setFlowMeterSinks(next: FlowMeterSinks | null): void {
  sinks = next;
}

export function recordFlowStep(event: FlowStepEvent): void {
  try {
    sinks?.onStep(event);
  } catch (err: unknown) {
    console.warn(`[flow-metrics] step record failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function recordFlowRun(event: FlowRunEvent): void {
  try {
    sinks?.onRun(event);
  } catch (err: unknown) {
    console.warn(`[flow-metrics] run record failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function recordFlowTokens(event: FlowTokenEvent): void {
  try {
    sinks?.onTokens(event);
  } catch (err: unknown) {
    console.warn(`[flow-metrics] token record failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function recordFlowManualStart(flowId: string, at: Date = new Date()): void {
  try {
    sinks?.onManual({ flowId, at });
  } catch (err: unknown) {
    console.warn(`[flow-metrics] manual start record failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
