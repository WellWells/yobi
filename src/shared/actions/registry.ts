import { DELAY_ACTION } from './delay';
import { FOREX_ACTION } from './forex';
import { IF_ACTION } from './if';
import { LLM_ACTION } from './llm';
import { TRANSLATE_ACTION } from './translate';
import { WEATHER_ACTION } from './weather';
import { YOUTUBE_INFO_ACTION } from './youtubeInfo';
import type { ActionDef, ParamDef } from './types';

const ACTIONS = [DELAY_ACTION, WEATHER_ACTION, TRANSLATE_ACTION, IF_ACTION, FOREX_ACTION, LLM_ACTION, YOUTUBE_INFO_ACTION] as const;

type Declared = (typeof ACTIONS)[number];

export type DeclaredType = Declared['type'];

export type ParamKey<T extends DeclaredType> = Extract<Declared, { type: T }>['params'][number]['key'];

type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never;

type SingleTypeKey<T extends DeclaredType> = true extends IsUnion<T> ? never : ParamKey<T>;

const BY_TYPE = new Map<string, ActionDef>(ACTIONS.map((action) => [action.type, action]));

export function allActions(): readonly ActionDef[] {
  return ACTIONS;
}

export function actionDef(type: string): ActionDef | undefined {
  return BY_TYPE.get(type);
}

export function undeclaredKeys(type: string, config: Readonly<Record<string, unknown>>): string[] {
  const action = BY_TYPE.get(type);
  if (!action) return [];
  const known = new Set([
    ...action.params.map((param) => param.key), ...(action.formKeys ?? []), ...(action.retiredKeys ?? []), ...(action.builtinKeys ?? []),
  ]);
  return Object.keys(config).filter((key) => !known.has(key));
}

export function paramOf<T extends DeclaredType>(type: T, key: SingleTypeKey<T>): ParamDef {
  const def = BY_TYPE.get(type)?.params.find((param) => param.key === key);
  if (!def) throw new Error(`No declared parameter "${key}" on "${type}"`);
  return def;
}
