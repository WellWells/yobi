import { ANALYSIS_TARGET_FIELDS, BOT_PLATFORMS, isModelUrlMissing } from '../shared/types';
import { defaultStored } from './configTypes';
import type { Config } from './configTypes';

const ONE_FEATURE_MODELS = ['flowGenerateUrl', 'memoryCurateUrl', 'flowSortUrl', 'writingToolsUrl', 'skillAuthorUrl'] as const;

export function resetMissingModels(config: Config): Partial<Config> {
  const isMissing = (url: string): boolean => isModelUrlMissing(url, config);
  const reset: Partial<Config> = {};

  if (isMissing(config.targetUrl)) reset.targetUrl = defaultStored.targetUrl;
  for (const field of ONE_FEATURE_MODELS) {
    if (isMissing(config[field])) reset[field] = '';
  }
  for (const platform of BOT_PLATFORMS) {
    const { llmDirect } = config[platform];
    if (isMissing(llmDirect.targetUrl)) {
      Object.assign(reset, { [platform]: { ...config[platform], llmDirect: { ...llmDirect, targetUrl: '' } } });
    }
  }
  const { search } = config.builtinCommands;
  if (isMissing(search.targetUrl)) {
    reset.builtinCommands = { ...config.builtinCommands, search: { ...search, targetUrl: '' } };
  }
  if (isMissing(config.yobiApi.targetUrl)) reset.yobiApi = { ...config.yobiApi, targetUrl: '' };
  for (const field of ANALYSIS_TARGET_FIELDS) {
    if (isMissing(config.linkAnalysis[field])) {
      reset.linkAnalysis = { ...config.linkAnalysis, ...reset.linkAnalysis, [field]: '' };
    }
  }
  return reset;
}
