import { config, regionHotkeyFilledIn, settleRegionHotkey } from './config';
import { isSamePress } from './hotkey';
import { sendLog } from './helpers';
import type { FlowDefinition } from '../shared/types';

function flowHotkeys(flow: FlowDefinition): string[] {
  return [flow.trigger, ...(flow.extraTriggers ?? [])]
    .flatMap((trigger) => (trigger?.type === 'hotkey' && trigger.keys ? [trigger.keys] : []));
}

export async function settleFilledInRegionHotkey(loadFlows: () => Promise<FlowDefinition[]>): Promise<void> {
  if (!regionHotkeyFilledIn()) return;
  const combo = config.regionHotkey;
  const flows = combo ? await loadFlows().catch(() => []) : [];
  const holder = flows.find((flow) => flow.enabled && flowHotkeys(flow).some((keys) => isSamePress(keys, combo)));
  if (holder) {
    config.regionHotkey = '';
    sendLog(`⌨️  Screen region hotkey left off: flow "${holder.name}" already uses ${combo}`);
  }
  settleRegionHotkey(config.regionHotkey);
}
