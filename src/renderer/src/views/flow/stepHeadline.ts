import { connectorStepNames } from './connectorStep';
import { isCodeSummary, llmProviderLabel, summarizeStep, type NamedModel } from './flowCapabilities';
import { isNamed } from './stepSummary/core';
import type { McpServerView, SkillInstance } from '../../../../shared/types';

export interface StepHeadline {
  title: string;
  detail: string;
  titleIsCode: boolean;
  detailIsCode: boolean;
}

function connectorSettings({ config }: SkillInstance, t: (key: string) => string, servers: readonly McpServerView[]): string {
  const server = (config.server ?? '').trim();
  const tool = (config.tool ?? '').trim();
  if (!server) return '';
  const names = connectorStepNames(servers, t);
  const call = tool ? `${names.mcpServerName(server)} · ${names.mcpToolTitle(server, tool)}` : names.mcpServerName(server);
  return `${call} ${config.arguments ?? ''}`.trim().replace(/\s+/g, ' ');
}

export function stepHeadline(
  step: SkillInstance,
  t: (key: string) => string,
  models: readonly NamedModel[] = [],
  servers: readonly McpServerView[] = [],
): StepHeadline {
  const label = step.label.trim();
  const named = isNamed(step, t);
  const settings = step.type === 'mcp' ? connectorSettings(step, t, servers) : summarizeStep(step.type, step.config);
  const provider = step.type === 'llm' ? llmProviderLabel(step.config.provider, models, t('flow.step.byokProvider')) : '';
  const summary = provider && settings ? `${provider} · ${settings}` : settings || provider;
  const code = isCodeSummary(step.type) && !provider;
  if (named) return { title: label, detail: summary, titleIsCode: false, detailIsCode: code };
  return { title: summary, detail: '', titleIsCode: code, detailIsCode: false };
}
