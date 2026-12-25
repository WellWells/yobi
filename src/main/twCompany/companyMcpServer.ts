import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, type ToolServer } from '../mcp/inProcessServer';
import { alsoNamed } from '../rail/railToolAliases';
import { checkCompanies } from './companyIndex';
import type { CompanyStore } from './companyStore';

export const COMPANY_TOOLS: Tool[] = [{
  name: 'tw_company_check',
  description: 'Look up a Taiwan company by 統編 (tax ID) or name: still operating, address, barred from government tenders? Covers schools and nonprofits, and up to 100 suppliers at once. A short name may match an unrelated business exactly. Never pick among candidates or treat incomplete coverage as clearance.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Business ID with leading zeros or Chinese name', ...alsoNamed('name', 'company', 'tax_id', 'ubn', 'id', 'company_id', '統編') },
      queries: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 100, ...alsoNamed('companies', 'ids', 'names', 'tax_ids') },
    },
    oneOf: [{ required: ['query'] }, { required: ['queries'] }],
  },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
}];

export function createCompanyMcpServer({ store }: { store: CompanyStore }): ToolServer {
  return createToolServer({
    name: 'Taiwan Company', tools: COMPANY_TOOLS,
    async dispatch(tool, args) {
      if (tool !== 'tw_company_check') throw new Error(`Unknown tool: ${tool}`);
      const words = (x: unknown) => (typeof x === 'number' ? String(x).padStart(8, '0') : x);
      const items = Array.isArray(args.queries ?? []) ? ((args.queries as unknown[] | undefined) ?? [args.query]).map(words) : null;
      if ((args.query !== undefined && args.queries !== undefined) || !Array.isArray(items) ||
          !items.length || items.length > 100 || items.some((x) => typeof x !== 'string' || !x.trim() || x.length > 160)) {
        throw new Error('Provide query or 1–100 queries as strings');
      }
      return checkCompanies(store, (items as string[]).map((x) => x.trim()));
    },
  });
}
