import { connectorTitle, connectorToolTitle } from '../../../../shared/builtinConnectors';
import { findStepServer } from '../../../../shared/mcpFlowStep';
import type { McpServerView, SkillInstance } from '../../../../shared/types';
import { useMcpStore } from '../../store/useMcpStore';

const NO_SERVERS: readonly McpServerView[] = [];

export function useStepServers(steps: readonly SkillInstance[]): readonly McpServerView[] {
  const calls = steps.some((step) => step.type === 'mcp');
  return useMcpStore((s) => (calls ? s.servers : NO_SERVERS));
}

export function connectorStepNames(
  servers: readonly McpServerView[],
  t: (key: string) => string,
): { mcpServerName: (ref: string) => string; mcpToolTitle: (ref: string, tool: string) => string } {
  return {
    mcpServerName: (ref) => connectorTitle(findStepServer(servers, ref) ?? { id: ref, name: ref }, t),
    mcpToolTitle: (ref, tool) => {
      const server = findStepServer(servers, ref);
      return connectorToolTitle(server?.id ?? ref, server?.tools.find((each) => each.name === tool) ?? { name: tool }, t);
    },
  };
}
