import type { FlowDefinition, FlowExecutionResult } from '../../shared/types';
import { folderKey } from '../../shared/conversationFolders';
import { batchSkipReason, planFlowBatch } from '../../shared/flowFolderRun';
import type { FlowFolderRunStartResult, FlowFolderRunState } from '../../shared/flowFolderRun';
import { stopWithDevice } from '../webClient/deviceWork';

export interface FlowFolderRunDeps {
  folderFlows: (folder: string) => Promise<FlowDefinition[] | null>;
  flowById: (flowId: string) => FlowDefinition | undefined;
  isBusy: (flowId: string) => boolean;
  fromBrowser: () => boolean;
  run: (flowId: string, signal: AbortSignal) => Promise<FlowExecutionResult>;
  broadcast: (states: FlowFolderRunState[]) => void;
  notifyDone: (state: FlowFolderRunState) => void;
  log: (line: string) => void;
}

interface ActiveBatch {
  state: FlowFolderRunState;
  stop: AbortController;
}

export class FlowFolderRunner {
  private readonly batches = new Map<string, ActiveBatch>();

  constructor(private readonly deps: FlowFolderRunDeps) {}

  list(): FlowFolderRunState[] {
    return [...this.batches.values()].map((batch) => ({ ...batch.state }));
  }

  async start(folder: string): Promise<FlowFolderRunStartResult> {
    const key = folderKey(folder);
    if (this.batches.has(key)) return { ok: false, reason: 'running' };
    const stop = new AbortController();
    const letGo = stopWithDevice(stop);
    let begun = false;
    try {
      const started = await this.begin(key, folder, stop, letGo);
      begun = started.ok;
      return started;
    } finally {
      if (!begun) letGo();
    }
  }

  private async begin(key: string, folder: string, stop: AbortController, letGo: () => void): Promise<FlowFolderRunStartResult> {
    const fromBrowser = this.deps.fromBrowser();
    const flows = await this.deps.folderFlows(folder);
    if (!flows) return { ok: false, reason: 'unknownFolder' };
    if (this.batches.has(key)) return { ok: false, reason: 'running' };
    const plan = planFlowBatch(flows, this.deps.isBusy, fromBrowser);
    if (plan.run.length === 0) return { ok: false, reason: 'nothing' };
    const state: FlowFolderRunState = {
      folder, flowIds: plan.run, done: 0, succeeded: [], failed: [], skipped: [], finished: false, stopped: false,
    };
    const batch: ActiveBatch = { state, stop };
    this.batches.set(key, batch);
    this.deps.log(`▶️ [Flow] Running category "${folder}": ${plan.run.length} flow(s), ${plan.skipped.length} left out`);
    this.publish();
    void this.drive(key, batch, fromBrowser).finally(letGo);
    return { ok: true, state: { ...state } };
  }

  stop(folder: string): boolean {
    const batch = this.batches.get(folderKey(folder));
    if (!batch || batch.stop.signal.aborted) return false;
    batch.state.stopped = true;
    batch.stop.abort();
    this.deps.log(`⏹️ [Flow] Stopped running category "${folder}"`);
    this.publish();
    return true;
  }

  stopAll(): void {
    for (const batch of this.batches.values()) {
      batch.state.stopped = true;
      batch.stop.abort();
    }
  }

  private async drive(key: string, batch: ActiveBatch, fromBrowser: boolean): Promise<void> {
    const { state, stop } = batch;
    try {
      for (const flowId of state.flowIds) {
        if (stop.signal.aborted) break;
        const flow = this.deps.flowById(flowId);
        if (!flow || batchSkipReason(flow, this.deps.isBusy(flowId), fromBrowser)) {
          state.skipped.push(flowId);
          state.done += 1;
          this.publish();
          continue;
        }
        state.currentFlowId = flowId;
        this.publish();
        let result: FlowExecutionResult | null = null;
        try {
          result = await this.deps.run(flowId, stop.signal);
        } catch (err: unknown) {
          this.deps.log(`⚠️ [Flow] Category run: "${flow.name}" threw: ${err instanceof Error ? err.message : String(err)}`);
        }
        delete state.currentFlowId;
        if (result?.aborted && stop.signal.aborted) break;
        if (result?.aborted) state.skipped.push(flowId);
        else if (result?.success) state.succeeded.push(flowId);
        else state.failed.push(flowId);
        state.done += 1;
        this.publish();
      }
    } finally {
      delete state.currentFlowId;
      state.finished = true;
      if (stop.signal.aborted) state.stopped = true;
      this.batches.delete(key);
      this.deps.log(`🏁 [Flow] Category "${state.folder}" ${state.stopped ? 'stopped' : 'done'}: ${state.succeeded.length} ok, ${state.failed.length} failed, ${state.skipped.length} skipped`);
      this.publish([state]);
      if (!state.stopped && state.succeeded.length + state.failed.length > 0) this.deps.notifyDone({ ...state });
    }
  }

  private publish(ended: FlowFolderRunState[] = []): void {
    this.deps.broadcast([...this.list(), ...ended.map((state) => ({ ...state }))]);
  }
}
