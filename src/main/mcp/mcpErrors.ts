export const MCP_UNAVAILABLE = 'MCP is unavailable';
export const MCP_SERVER_NOT_FOUND = 'Server not found';
export const MCP_UNKNOWN_SERVER = 'Unknown MCP server';
export const MCP_UNKNOWN_BUILTIN = 'Unknown built-in connector';
export const MCP_INVALID_URL_PREFIX = 'Invalid MCP server URL: ';
export const MCP_URL_NEEDS_HTTPS = 'MCP server URL must use https';

export const MCP_AUTH_DENIED_PREFIX = 'Authorization failed: ';
export const MCP_AUTH_STATE_MISMATCH = 'OAuth state mismatch — possible CSRF, authorization rejected';
export const MCP_AUTH_MISSING_CODE = 'Authorization response missing the code';
export const MCP_AUTH_TIMED_OUT = 'Timed out waiting for authorization';
export const MCP_AUTH_CANCELLED = 'Authorization cancelled';
export const MCP_AUTH_NOT_A_WEB_PAGE = 'the sign-in address the server gave is not an https page';

export type McpAuthPageKey =
  | 'mcp.auth.success'
  | 'mcp.auth.failed'
  | 'mcp.auth.incomplete'
  | 'mcp.auth.noPending'
  | 'mcp.auth.notFound';

export type McpAuthPageText = (key: McpAuthPageKey, vars?: Record<string, string>) => string;
