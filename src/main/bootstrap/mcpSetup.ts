import { app, shell } from 'electron';
import { IPC } from '../../shared/types';
import type { McpServerView } from '../../shared/types';
import { config, saveConfig } from '../config';
import { getAppVersion } from '../appVersion';
import { sendLog, sendToRenderer } from '../helpers';
import { getLangCache, t } from '../i18n';
import { initMcpRegistry } from '../mcp';
import { localizeServerViews } from '../mcp/mcpServerViews';
import { decidePttConnectorDefault } from '../ptt/pttDefault';
import { decideTaiwanRailDefault } from '../rail/railDefault';
import { decideTwDataDefaults } from '../twData/twDataDefaults';

function applyLocaleConnectorDefaults(): void {
  const languages = app.getPreferredSystemLanguages();
  const rail = decideTaiwanRailDefault(config, languages);
  const ptt = decidePttConnectorDefault(config, languages);
  const twData = decideTwDataDefaults(config, languages);
  if (!rail && !ptt && !twData) return;
  const patch = { ...rail, ...ptt, ...twData };
  Object.assign(config, patch);
  saveConfig(patch);
  const system = `system language ${languages[0] ?? 'unknown'}`;
  if (rail) sendLog(`Taiwan rail connector default: ${rail.taiwanRailEnabled ? 'on' : 'off'} (${system})`);
  for (const [flag, on] of Object.entries(twData ?? {})) sendLog(`${flag} default: ${on ? 'on' : 'off'} (${system})`);
  if (ptt) sendLog(`PTT connector default: ${ptt.pttConnectorEnabled ? 'on' : 'off'} (${system})`);
}

export function initMcp(): void {
  applyLocaleConnectorDefaults();
  const registry = initMcpRegistry({
    clientVersion: getAppVersion(),
    broadcast: (servers: McpServerView[]) => sendToRenderer(IPC.MCP_SERVER_STATUS, localizeServerViews(servers)),
    openExternal: (url: string) => shell.openExternal(url),
    log: sendLog,
    authPageText: (key, vars) => t(getLangCache(), key, vars),
  });
  void registry.syncOnBoot();
}
