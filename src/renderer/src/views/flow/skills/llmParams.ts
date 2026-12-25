import { paramOf, readFlag, type ParamKey } from '../../../../../shared/actions';

export function llmLabel(key: ParamKey<'llm'>): string {
  return paramOf('llm', key).labelKey;
}

export function llmFlag(config: Record<string, string>, key: ParamKey<'llm'>): boolean {
  return readFlag(paramOf('llm', key), config[key]);
}
