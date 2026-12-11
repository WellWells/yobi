import { readMinistryPage, requireEventDate } from './lawRemote';
import { ymd } from './lawText';

const WAGES = 'https://apiservice.mol.gov.tw/OdService/download/A17000000J-020050-84m';

export async function readWageAdjustments(asOf: string, fetchText = readMinistryPage) {
  requireEventDate(asOf);
  const data: unknown = JSON.parse(await fetchText(WAGES));
  if (!Array.isArray(data)) throw new Error('Unrecognized official minimum wage dataset.');
  const rows = data.map((row: Record<string, unknown>) => {
    const day = row?.['實施日期（西元）'];
    const text = row?.['內容/調整金額（新台幣）'];
    if (typeof day !== 'string' || !/^\d{8}$/.test(day) || typeof text !== 'string' || !text.trim()) {
      throw new Error('Incomplete official minimum wage record.');
    }
    return { effective_on: ymd(day), text: text.trim() };
  });
  const adjustments = rows.filter((row) => row.effective_on <= asOf)
    .sort((a, b) => b.effective_on.localeCompare(a.effective_on)).slice(0, 5);
  if (!adjustments.length) throw new Error('No wage adjustments found for this date.');
  return { as_of: asOf, adjustments, source: '勞動部', url: 'https://data.gov.tw/dataset/6281',
    note: 'Newest first. A row may change only monthly or hourly pay; use the latest applicable row for the requested unit.' };
}
