import { MessageSquare } from 'lucide-react';
import { NotionIcon } from './brandIcons';
import { FLOW_COMMAND_ICON } from './chatModes';
import { MODELS } from './models';
import type { ModelIcon, ModelOption } from './models';

function normalise(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

export function providerIconFor(
  provider: string | undefined,
  models: readonly ModelOption[],
  flowLabel: string,
): ModelIcon {
  const name = normalise(provider ?? '');
  if (!name) return MessageSquare;
  if (name === normalise(flowLabel)) return FLOW_COMMAND_ICON;
  if (name === 'notion') return NotionIcon;
  const match = [...MODELS, ...models].find((model) => normalise(model.label) === name);
  return match?.icon ?? MessageSquare;
}
