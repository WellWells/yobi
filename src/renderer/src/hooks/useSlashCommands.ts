import { useCallback, useMemo } from 'react';
import { CHAT_BUILTIN_COMMAND_NAMES } from '../../../shared/mcpCommand';
import {
  BUILTIN_AGENT_COMMAND,
  BUILTIN_AGENT_FLOW_ID,
  BUILTIN_CHAT_COMMAND,
  BUILTIN_CHAT_FLOW_ID,
  BUILTIN_MODEL_COMMAND,
  BUILTIN_MODEL_FLOW_ID,
  BUILTIN_NEW_ALIAS,
  BUILTIN_NEW_COMMAND,
  BUILTIN_NEW_FLOW_ID,
  BUILTIN_RECAP_COMMAND,
  BUILTIN_RECAP_FLOW_ID,
} from '../../../shared/types';
import { imageChatCommand, useChatCommands, type ChatCommand } from './useChatCommands';
import { useMcpCommands } from './useMcpCommands';

interface SlashCommandOptions {
  hasRecapTarget: boolean;
  imageToolsEnabled: boolean;
  t: (key: string) => string;
}

export function useSlashCommands({ hasRecapTarget, imageToolsEnabled, t }: SlashCommandOptions): ChatCommand[] {
  const flowCommands = useChatCommands();
  const describeMcpCommand = useCallback(
    ({ connected }: { connected: boolean }) => (connected
      ? t('chat.command.mcp.description')
      : t('chat.command.mcp.disconnected')),
    [t],
  );
  const mcpCommands = useMcpCommands(describeMcpCommand);
  return useMemo<ChatCommand[]>(() => {
    return [
      {
        flowId: BUILTIN_NEW_FLOW_ID,
        command: BUILTIN_NEW_COMMAND,
        aliases: [BUILTIN_NEW_ALIAS],
        description: t('chat.command.new.description'),
        action: true,
      },
      {
        flowId: BUILTIN_MODEL_FLOW_ID,
        command: BUILTIN_MODEL_COMMAND,
        description: t('chat.command.model.description'),
      },
      ...(hasRecapTarget ? [{
        flowId: BUILTIN_RECAP_FLOW_ID,
        command: BUILTIN_RECAP_COMMAND,
        description: t('chat.command.recap.description'),
        action: true as const,
      }] : []),
      {
        flowId: BUILTIN_CHAT_FLOW_ID,
        command: BUILTIN_CHAT_COMMAND,
        description: t('chat.command.chat.description'),
      },
      {
        flowId: BUILTIN_AGENT_FLOW_ID,
        command: BUILTIN_AGENT_COMMAND,
        description: t('agent.command.description'),
      },
      ...(imageToolsEnabled ? [imageChatCommand(t('chat.command.image.description'))] : []),
      ...mcpCommands,
      ...flowCommands.filter((c) => !CHAT_BUILTIN_COMMAND_NAMES.has(c.command)),
    ];
  }, [flowCommands, mcpCommands, hasRecapTarget, imageToolsEnabled, t]);
}
