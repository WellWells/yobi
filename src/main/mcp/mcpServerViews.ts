import { findBuiltinConnector } from '../../shared/builtinConnectors';
import type { McpServerActionResult, McpServerView, McpToolInfo } from '../../shared/types';
import { getLangCache, localizeUserFacingError, t } from '../i18n';

type Strings = Record<string, string>;

function localizeTools(server: McpServerView, strings: Strings): McpToolInfo[] {
  if (!findBuiltinConnector(server.id)) return server.tools;
  return server.tools.map((tool) => {
    const title = t(strings, `settings.mcp.tool.${tool.name}`);
    return title === `settings.mcp.tool.${tool.name}` ? tool : { ...tool, title };
  });
}

export function localizeServerViews(servers: McpServerView[]): McpServerView[] {
  const strings = getLangCache();
  return servers.map((server) => {
    const tools = localizeTools(server, strings);
    if (!server.error && tools === server.tools) return server;
    return {
      ...server,
      tools,
      ...(server.error ? { error: localizeUserFacingError(server.error, strings) } : {}),
    };
  });
}

export function localizeActionResult(result: McpServerActionResult): McpServerActionResult {
  return {
    ...result,
    servers: localizeServerViews(result.servers),
    ...(result.error ? { error: localizeUserFacingError(result.error, getLangCache()) } : {}),
  };
}
