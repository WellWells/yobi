import { connectorGrant } from '../../../../../../shared/botPermissions';
import { botBundleOf } from '../../../../../../shared/builtinConnectors';
import { anyBotEnabled, whoCanUse, whoCanUseText } from '../botPermissionsView';
import type { BotRoster } from '../botPermissionsView';

export interface ConnectorBotAccess {
  summary?: string;
  captions: ReadonlyMap<string, string>;
}

export function connectorBotAccess(
  roster: BotRoster,
  serverIds: readonly string[],
  t: (key: string) => string,
): ConnectorBotAccess {
  const captions = new Map<string, string>();
  if (!anyBotEnabled(roster)) return { captions };
  let ownerOnlyAny = false;
  for (const id of serverIds) {
    const bundle = botBundleOf(id);
    if (bundle === 'chat') {
      captions.set(id, t('settings.mcp.botAccess.everyone'));
      continue;
    }
    const who = whoCanUse(roster, bundle ?? connectorGrant(id));
    if (who.owner && who.labels.length === 0) {
      ownerOnlyAny = true;
      continue;
    }
    captions.set(id, whoCanUseText(who, 'connector', t));
  }
  return ownerOnlyAny ? { summary: t('settings.mcp.botAccess.default'), captions } : { captions };
}
