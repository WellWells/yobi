import { normalizeTitle } from '../../../shared/conversationTitle';
import { cleanRecap } from '../../../shared/recap';
import { IDENTIFIER, NON_LATIN_LETTER, holdsWebAddress, namesToolId, withoutUnseen } from '../../../shared/agentStepLabel';
import { maskSecrets } from './secretMask';

export { IDENTIFIER, NON_LATIN_LETTER };

export const DOING_MAX = 60;

const DOING_SCAN = DOING_MAX * 8;

const PLACEHOLDER = /few words|answer language|no tool names|^string$/i;

export function readDoing(obj: Record<string, unknown>, tool: string): { doing?: string } {
  if (typeof obj.doing !== 'string') return {};
  const plain = withoutUnseen(obj.doing.slice(0, DOING_SCAN))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*<(.*)>\s*$/s, '$1');
  const line = cleanRecap(normalizeTitle(maskSecrets(plain, false)), DOING_MAX);
  if (!line || IDENTIFIER.test(line) || holdsWebAddress(line) || PLACEHOLDER.test(line)) return {};
  return namesToolId(line, tool) ? {} : { doing: line };
}
