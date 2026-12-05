import { boundaryForRisk, interpretGeneric } from '../toolContracts';
import type { ConfirmPolicy, ToolContract, ToolRisk } from '../toolContracts';

const CHANGE_TITLES: Readonly<Record<string, string>> = {
  yobi_set_flows_enabled: 'agent.tool.yobi.yobi_set_flows_enabled',
  yobi_set_model: 'agent.tool.yobi.yobi_set_model',
  yobi_set_settings: 'agent.tool.yobi.yobi_set_settings',
  yobi_delete_conversations: 'agent.tool.yobi.yobi_delete_conversations',
  yobi_reset_statistics: 'agent.tool.yobi.yobi_reset_statistics',
  yobi_install_update: 'agent.tool.yobi.yobi_install_update',
  yobi_restart: 'agent.tool.yobi.yobi_restart',
};

function contract(tool: string, risk: ToolRisk, confirm: ConfirmPolicy): ToolContract {
  return {
    risk: () => risk,
    boundary: () => boundaryForRisk(risk),
    confirm: () => confirm,
    interpret: (text, isError) => interpretGeneric(text, isError, tool),
    ...(risk === 'read' ? {} : { titleKey: CHANGE_TITLES[tool] }),
  };
}

type Args = Record<string, unknown>;

type Precheck = (args: Args) => Promise<string | null>;

let settingsPrecheck: Precheck | null = null;

export function setYobiSettingsPrecheck(check: Precheck): void {
  settingsPrecheck = check;
}

export const YOBI_CONTRACTS: Readonly<Record<string, ToolContract>> = {
  yobi_overview: contract('yobi_overview', 'read', 'never'),
  yobi_list_flows: contract('yobi_list_flows', 'read', 'never'),
  yobi_list_models: contract('yobi_list_models', 'read', 'never'),
  yobi_list_conversations: contract('yobi_list_conversations', 'read', 'never'),
  yobi_check_update: contract('yobi_check_update', 'read', 'never'),
  yobi_test_api_keys: contract('yobi_test_api_keys', 'read', 'never'),
  yobi_set_flows_enabled: contract('yobi_set_flows_enabled', 'mutating', 'ask'),
  yobi_set_model: contract('yobi_set_model', 'mutating', 'ask'),
  yobi_get_settings: contract('yobi_get_settings', 'read', 'never'),
  yobi_set_settings: { ...contract('yobi_set_settings', 'mutating', 'ask'), precheck: async (args) => (settingsPrecheck ? settingsPrecheck(args) : null) },
  yobi_delete_conversations: contract('yobi_delete_conversations', 'destructive', 'always'),
  yobi_reset_statistics: contract('yobi_reset_statistics', 'destructive', 'always'),
  yobi_install_update: contract('yobi_install_update', 'mutating', 'always'),
  yobi_restart: contract('yobi_restart', 'mutating', 'always'),
};
