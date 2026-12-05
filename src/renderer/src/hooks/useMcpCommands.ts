import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { assignMcpCommandNames, mcpCommandFlowId, reservedCommandOwners } from '../../../shared/mcpCommand';
import type { McpCommandAssignment, McpCommandOwner } from '../../../shared/mcpCommand';
import { reachableOnSend } from '../../../shared/mcpConnectOnUse';
import { useSavedFlows } from '../store/useSavedFlows';
import { useMcpStore } from '../store/useMcpStore';
import { useChatCommands } from './useChatCommands';
import type { ChatCommand } from './useChatCommands';
import type { McpServerView } from '../../../shared/types';

export function useReservedCommandOwners(): ReadonlyMap<string, McpCommandOwner> {
  const flowCommands = useChatCommands();
  const flows = useSavedFlows();
  return useMemo(() => {
    const names = new Map(flows.map((flow) => [flow.id, flow.name]));
    return reservedCommandOwners(flowCommands, (id) => names.get(id) ?? '');
  }, [flowCommands, flows]);
}

export function useMcpCommandAssignment(): McpCommandAssignment<McpServerView> {
  const servers = useMcpStore(useShallow((s) => s.servers));
  const owners = useReservedCommandOwners();
  return useMemo(() => {
    const usable = servers.filter((server) => server.agentEnabled !== false);
    return assignMcpCommandNames(usable, new Map(owners));
  }, [servers, owners]);
}

export function useMcpCommands(describe: (server: { connected: boolean }) => string): ChatCommand[] {
  const { assigned } = useMcpCommandAssignment();
  return useMemo(() => assigned.map(({ server, command }) => ({
    flowId: mcpCommandFlowId(server.id),
    command,
    description: describe({ connected: reachableOnSend(server) }),
    connectorUrl: server.url,
  })), [assigned, describe]);
}
