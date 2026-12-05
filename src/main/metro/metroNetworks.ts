import type { MetroNetwork, MetroOperator } from './metroTypes';

export type MetroRegion = 'north' | 'central' | 'south';

export interface NetworkInfo {
  zh: string;
  en: string;
  region: MetroRegion;
  operator: MetroOperator;
}

export const NETWORK_INFO: Readonly<Record<MetroNetwork, NetworkInfo>> = {
  trtc: { zh: '台北捷運', en: 'Taipei Metro', region: 'north', operator: 'trtc' },
  tymc: { zh: '桃園機場捷運', en: 'Taoyuan Airport MRT', region: 'north', operator: 'tymc' },
  danhai: { zh: '淡海輕軌', en: 'Danhai LRT', region: 'north', operator: 'ntmetro' },
  ankeng: { zh: '安坑輕軌', en: 'Ankeng LRT', region: 'north', operator: 'ntmetro' },
  sanying: { zh: '三鶯線', en: 'Sanying Line', region: 'north', operator: 'ntmetro' },
  tmrt: { zh: '台中捷運', en: 'Taichung MRT', region: 'central', operator: 'tmrt' },
  krtc: { zh: '高雄捷運', en: 'Kaohsiung MRT', region: 'south', operator: 'krtc' },
  klrt: { zh: '高雄環狀輕軌', en: 'Kaohsiung Circular LRT', region: 'south', operator: 'krtc' },
};

export function networkName(network: MetroNetwork): string {
  return NETWORK_INFO[network].zh;
}

export const NTMETRO_TRANSFER_DISCOUNT_NTD = 8;

export interface TransferLink {
  a: { network: MetroNetwork; code: string };
  b: { network: MetroNetwork; code: string };
  cardDiscount: boolean;
}

export const NORTH_TRANSFERS: readonly TransferLink[] = [
  { a: { network: 'trtc', code: 'R10' }, b: { network: 'tymc', code: 'A1' }, cardDiscount: false },
  { a: { network: 'trtc', code: 'O15' }, b: { network: 'tymc', code: 'A2' }, cardDiscount: false },
  { a: { network: 'trtc', code: 'Y20' }, b: { network: 'tymc', code: 'A3' }, cardDiscount: false },
  { a: { network: 'trtc', code: 'R27' }, b: { network: 'danhai', code: 'V01' }, cardDiscount: true },
  { a: { network: 'trtc', code: 'Y08' }, b: { network: 'ankeng', code: 'K09' }, cardDiscount: true },
  { a: { network: 'trtc', code: 'BL01' }, b: { network: 'sanying', code: 'LB01' }, cardDiscount: true },
];

export const TRANSFER_ALLOWANCE_MIN = 10;
