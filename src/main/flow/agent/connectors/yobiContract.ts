import { boundaryForRisk, interpretGeneric } from '../toolContracts';
import type { ConfirmPolicy, DescribedRow, ToolCaller, ToolContract, ToolRisk } from '../toolContracts';
import { YOBI_SEND_PARTS } from './yobiSendContract';

const CHANGE_TITLES: Readonly<Record<string, string>> = {
  yobi_set_flows_enabled: 'agent.tool.yobi.yobi_set_flows_enabled',
  yobi_set_model: 'agent.tool.yobi.yobi_set_model',
  yobi_set_settings: 'agent.tool.yobi.yobi_set_settings',
  yobi_delete_conversations: 'agent.tool.yobi.yobi_delete_conversations',
  yobi_restore_conversations: 'agent.tool.yobi.yobi_restore_conversations',
  yobi_reset_statistics: 'agent.tool.yobi.yobi_reset_statistics',
  yobi_install_update: 'agent.tool.yobi.yobi_install_update',
  yobi_restart: 'agent.tool.yobi.yobi_restart',
  yobi_set_skills_enabled: 'agent.tool.yobi.yobi_set_skills_enabled',
  yobi_send_message: 'agent.tool.yobi.yobi_send_message',
};

type Precheck = (args: Record<string, unknown>, caller: ToolCaller) => Promise<string | null>;

let prechecks: Readonly<Record<string, Precheck>> = {};

export function setYobiPrechecks(checks: Readonly<Record<string, Precheck>>): void {
  prechecks = checks;
}

type QuestionRows = (args: Record<string, unknown>, caller: ToolCaller) => Promise<DescribedRow[]>;

let questionRows: Readonly<Record<string, QuestionRows>> = {};

export function setYobiQuestionRows(rows: Readonly<Record<string, QuestionRows>>): void {
  questionRows = rows;
}

function contract(tool: string, risk: ToolRisk, confirm: ConfirmPolicy): ToolContract {
  return {
    risk: () => risk,
    boundary: () => boundaryForRisk(risk),
    confirm: () => confirm,
    interpret: (text, isError) => interpretGeneric(text, isError, tool),
    ...(risk === 'read' ? {} : {
      titleKey: CHANGE_TITLES[tool],
      precheck: async (args, caller) => prechecks[tool]?.(args, caller) ?? null,
      effects: async (args, caller) => questionRows[tool]?.(args, caller) ?? [],
    }),
  };
}

export const YOBI_CONTRACTS: Readonly<Record<string, ToolContract>> = {
  yobi_overview: contract('yobi_overview', 'read', 'never'),
  yobi_list_flows: contract('yobi_list_flows', 'read', 'never'),
  yobi_list_models: contract('yobi_list_models', 'read', 'never'),
  yobi_list_conversations: contract('yobi_list_conversations', 'read', 'never'),
  yobi_search_conversations: contract('yobi_search_conversations', 'read', 'never'),
  yobi_check_update: contract('yobi_check_update', 'read', 'never'),
  yobi_test_api_keys: contract('yobi_test_api_keys', 'read', 'never'),
  yobi_set_flows_enabled: contract('yobi_set_flows_enabled', 'mutating', 'ask'),
  yobi_set_model: contract('yobi_set_model', 'mutating', 'ask'),
  yobi_get_settings: contract('yobi_get_settings', 'read', 'never'),
  yobi_set_settings: contract('yobi_set_settings', 'mutating', 'ask'),
  yobi_list_deleted_conversations: contract('yobi_list_deleted_conversations', 'read', 'never'),
  yobi_restore_conversations: contract('yobi_restore_conversations', 'mutating', 'ask'),
  yobi_delete_conversations: contract('yobi_delete_conversations', 'destructive', 'always'),
  yobi_reset_statistics: contract('yobi_reset_statistics', 'destructive', 'always'),
  yobi_install_update: contract('yobi_install_update', 'mutating', 'always'),
  yobi_restart: contract('yobi_restart', 'mutating', 'always'),
  yobi_line_status: contract('yobi_line_status', 'read', 'never'),
  yobi_line_sync: { ...contract('yobi_line_sync', 'reversible', 'never'), boundary: () => null },
  yobi_list_skills: contract('yobi_list_skills', 'read', 'never'),
  yobi_set_skills_enabled: contract('yobi_set_skills_enabled', 'mutating', 'ask'),
  yobi_send_message: { ...contract('yobi_send_message', 'external', 'always'), ...YOBI_SEND_PARTS },
};
