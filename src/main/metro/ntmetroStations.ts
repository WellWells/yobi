import type { MetroStation } from './metroTypes';

type Row = readonly [code: string, zh: string, en: string];

function stations(network: MetroStation['network'], line: string, rows: readonly Row[]): MetroStation[] {
  return rows.map(([code, zh, en]) => ({ network, codes: [code], zh, en, lines: [line] }));
}

export const DANHAI_STATIONS: readonly MetroStation[] = stations('danhai', 'V', [
  ['V01', '紅樹林', 'Hongshulin'],
  ['V02', '竿蓁林', 'Ganzhenlin'],
  ['V03', '淡金鄧公', 'Danjin Denggong'],
  ['V04', '淡江大學', 'Tamkang University'],
  ['V05', '淡金北新', 'Danjin Beixin (Beitouzi)'],
  ['V06', '新市一路', 'Xinshi 1st Rd.'],
  ['V07', '淡水行政中心', 'Tamsui District Office'],
  ['V08', '濱海義山', 'Binhai Yishan'],
  ['V09', '濱海沙崙', 'Binhai Shalun'],
  ['V10', '淡海新市鎮', 'Danhai New Town'],
  ['V11', '崁頂', 'Kanding'],
  ['V26', '淡水漁人碼頭', "Tamsui Fisherman's Wharf"],
  ['V27', '沙崙', 'Shalun'],
  ['V28', '台北海洋大學', 'Taipei University of Marine Technology'],
]);

export const DANHAI_GREEN = ['V01', 'V02', 'V03', 'V04', 'V05', 'V06', 'V07', 'V08', 'V09', 'V10', 'V11'] as const;
export const DANHAI_BLUE = ['V01', 'V02', 'V03', 'V04', 'V05', 'V06', 'V07', 'V08', 'V09', 'V28', 'V27', 'V26'] as const;
export const DANHAI_JUNCTION = 'V09';

export const ANKENG_STATIONS: readonly MetroStation[] = stations('ankeng', 'K', [
  ['K01', '雙城', 'Shuangcheng'],
  ['K02', '玫瑰中國城', 'Rose China Town'],
  ['K03', '台北小城', 'Taipei Xiaocheng'],
  ['K04', '耕莘安康院區', 'Cardinal Tien Hospital An Kang Branch'],
  ['K05', '景文科大', 'Jinwen University of Science and Technology'],
  ['K06', '安康', 'Ankang'],
  ['K07', '陽光運動公園', 'Sunshine Sports Park'],
  ['K08', '新和國小', 'Xinhe Elementary School'],
  ['K09', '十四張', 'Shisizhang'],
]);

export const ANKENG_LINE = ['K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07', 'K08', 'K09'] as const;

export const SANYING_STATIONS: readonly MetroStation[] = stations('sanying', 'LB', [
  ['LB01', '頂埔', 'Dingpu'],
  ['LB02', '媽祖田', 'Mazutian'],
  ['LB03', '長壽山', 'Changshoushan'],
  ['LB04', '橫溪', 'Hengxi'],
  ['LB05', '龍埔', 'Longpu'],
  ['LB06', '三峽', 'Sanxia'],
  ['LB07', '臺北大學', 'National Taipei University'],
  ['LB08', '鶯歌車站', 'Yingge Station'],
  ['LB09', '陶瓷老街', 'Ceramics Old Street'],
  ['LB10', '國華', 'Guohua'],
  ['LB11', '永吉公園', 'Yongji Park'],
  ['LB12', '鶯桃福德', 'Yingtao Fude'],
]);

export const SANYING_LINE = SANYING_STATIONS.map((s) => s.codes[0]);

export const NTMETRO_STATIONS: readonly MetroStation[] = [...DANHAI_STATIONS, ...ANKENG_STATIONS, ...SANYING_STATIONS];
