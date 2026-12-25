import type { AgentRunState } from '../../shared/types';
import { BUILTIN_YOBI_SERVER_ID } from '../../shared/builtinConnectors';
import type { AgentRunRequest } from '../chat/agentCommand';
import { knowledgeEntriesFor } from '../flow/agent/agentKnowledge';
import {
  BOT_CHAT_TOOL_SCOPE, BOT_TOOL_SCOPE, withDocumentCapability, withFlowCapability, withKnowledgeCapability, withLocalCapability,
  withPictureCapability, withShellCapability, withWebCapability,
} from '../flow/agent/agentTools';
import { botRunConnectorScope } from './runGrants';

export type GrantedRunScope = Pick<AgentRunRequest, 'toolScope' | 'linkQuestions' | 'allowedMcpServerIds' | 'deniedMcpServerIds' | 'shellInChat' | 'shellTrustInChat' | 'connectorChangesInChat' | 'flowsInChat' | 'readAnywhere' | 'ownConversations'>;

export interface RunApprovals {
  connectorChanges: boolean;
  flows: NonNullable<AgentRunRequest['flowsInChat']> | null;
  readAnywhere: boolean;
}

export function grantedRunScope(state: AgentRunState, approvals: RunApprovals, sendsFiles: boolean): GrantedRunScope {
  const full = state.botScope === 'agent';
  const grants = state.botGrants;
  const shell = full && grants?.shell === true;
  const web = grants?.web !== false && state.web !== false;
  const flows = full ? approvals.flows : null;
  const knowledge = full ? grants?.knowledge ?? 'none' : 'none';
  const toolScope = withKnowledgeCapability(withDocumentCapability(withFlowCapability(withPictureCapability(withWebCapability(
    withShellCapability(withLocalCapability(full ? BOT_TOOL_SCOPE : BOT_CHAT_TOOL_SCOPE, grants?.local === true), shell),
    web,
  ), web), flows !== null), sendsFiles), knowledgeEntriesFor(knowledge === 'none' ? [] : knowledge, [], ''));
  const reach = botRunConnectorScope(grants);
  const manage = full && grants?.manage === true;
  const changes = full && approvals.connectorChanges && grants?.connectors !== 'none'
    ? { connectorChangesInChat: true as const }
    : manage ? { connectorChangesInChat: [BUILTIN_YOBI_SERVER_ID] } : {};
  return {
    toolScope,
    linkQuestions: true,
    ...(reach.allowed ? { allowedMcpServerIds: reach.allowed } : {}),
    ...(reach.denied ? { deniedMcpServerIds: reach.denied } : {}),
    ...(shell ? { shellInChat: true, ...(approvals.connectorChanges ? { shellTrustInChat: true } : {}) } : {}),
    ...changes,
    ...(flows ? { flowsInChat: flows } : {}),
    ...(full && grants?.local === true && approvals.readAnywhere ? { readAnywhere: true } : {}),
    ...(full && approvals.readAnywhere ? { ownConversations: true } : {}),
  };
}
