import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createToolServer, ToolError, type ToolServer } from '../mcp/inProcessServer';
import { JOINED_FROM } from '../mcp/schemaAliases';
import { alsoNamed, enumAliases } from '../rail/railToolAliases';
import { closures } from './closures';
import { housePrices } from './housePrices';
import type { LifeDeps } from './lifeSources';
import { outages } from './outages';
import { youbike } from './youbike';

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const PLACE_PARTS = ['city', 'county', 'area', 'district', 'road', 'station', 'address'];
const place = { type: 'string', description: 'Place in Chinese, including city for ambiguous districts',
  ...alsoNamed('location', 'query', ...PLACE_PARTS), [JOINED_FROM]: PLACE_PARTS };

export const LIFE_TOOLS: Tool[] = [
  {
    name: 'tw_outages', annotations,
    description: 'Taiwan water and power outages (停水、停電) at an address or district, from the notices published now. Includes reduced pressure and planned power interruptions. Quote the area and qualify possible matches. No matching notice does not guarantee service.',
    inputSchema: {
      type: 'object', required: ['place'],
      properties: {
        place,
        kind: { type: 'string', enum: ['all', 'water', 'power'], ...alsoNamed('type', 'utility'),
          ...enumAliases({ all: ['both', '全部'], water: ['停水', '水', '降壓'], power: ['electricity', 'electric', '停電', '電'] }) },
        date: { type: 'string', description: 'Taipei YYYY-MM-DD; omit for everything not over yet', ...alsoNamed('day') },
      },
    },
  },
  {
    name: 'tw_closures', annotations,
    description: 'Taiwan work and school closures (停班停課、颱風假): what each city government has announced for today and tomorrow. Quote the official bulletin and its update time. Never infer a holiday from a missing row.',
    inputSchema: { type: 'object', properties: { place } },
  },
  {
    name: 'tw_youbike', annotations,
    description: 'YouBike (公共自行車) near a place now: bikes to rent and docks to return to. Finds bikes, e-bikes where reported, and docks in Taipei, New Taipei or Taichung by place or coordinates. Check service and update time.',
    inputSchema: {
      type: 'object', anyOf: [{ required: ['place'] }, { required: ['lat', 'lon'] }],
      properties: {
        place,
        lat: { type: 'number', ...alsoNamed('latitude') },
        lon: { type: 'number', ...alsoNamed('lng', 'longitude') },
      },
    },
  },
  {
    name: 'tw_house_prices', annotations,
    description: 'Taiwan house prices per ping (實價登錄) in a district or road: sales, presales or rent. Summarizes registered deals in NTD. Report publication lag, gaps, exclusions and small samples.',
    inputSchema: {
      type: 'object', required: ['city', 'district'],
      properties: {
        city: { type: 'string', ...alsoNamed('county', 'municipality') },
        district: { type: 'string', ...alsoNamed('town', 'township', 'area') },
        road: { type: 'string', ...alsoNamed('street', 'address') },
        kind: { type: 'string', enum: ['sale', 'presale', 'rent'], ...alsoNamed('type', 'transaction_type'),
          ...enumAliases({ sale: ['買賣', '成屋', 'buy'], presale: ['預售', '預售屋', 'pre-sale'], rent: ['租賃', '租屋', 'rental'] }) },
        building_type: { type: 'string', ...alsoNamed('building', 'property_type', 'buildingType') },
        months: { type: 'integer', minimum: 1, maximum: 12, description: 'Lookback in months, default 6', ...alsoNamed('last_months') },
      },
    },
  },
];

export function createLifeMcpServer(deps: LifeDeps): ToolServer {
  return createToolServer({
    name: 'Taiwan Life', tools: LIFE_TOOLS,
    async dispatch(name, args) {
      const value = await lookup(deps, name, args);
      if (value.status === 'unknown' && !('office_calendar' in value) && !value.sources.some((source) => !source.stale?.expired)) {
        throw new ToolError('Unavailable', 'No readable official source', value);
      }
      return value;
    },
  });
}

async function lookup(deps: LifeDeps, name: string, args: Record<string, unknown>) {
  const location = String(args.place ?? '').trim();
  switch (name) {
    case 'tw_outages': return outages(deps.store, location, String(args.kind ?? 'all'), args.date === undefined ? undefined : String(args.date));
    case 'tw_closures': return closures(deps.store, location);
    case 'tw_youbike': return youbike(deps.store, location, args.lat === undefined ? undefined : Number(args.lat),
      args.lon === undefined ? undefined : Number(args.lon));
    case 'tw_house_prices': return housePrices(deps, args);
    default: throw new Error(`Unknown tool: ${name}`);
  }
}
