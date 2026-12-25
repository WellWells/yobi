import type { FlowVariable, SkillInstance } from '../../shared/types';
import { RUN_ARGV_KEY, resolveRunArgs } from './runArgs';
import { SHELL_ENV_KEY, fillShellCommand, stepShell } from './shellValues';
import { escapeRegExp } from '../../shared/regex';
import { parseJsonStringArray } from '../../shared/urlRows';
import {
  getProducedFiles, interpolate, interpolateBrowserUrls, interpolateCode, interpolateConfig,
  PRODUCED_FILES_KEY, resolveMagicUploadFile,
} from './interpolation';
import { resolveMcpArguments } from './skills/mcpCall';
import { signInUseOf, signedInSitesOf } from './skills/readAccess';
import { botStepTargets, splitTargets } from '../../shared/botRecipients';
import { FLOW_VAR_PREFIX } from '../../shared/flowVariables';
import { TRIGGER_IS_INPUT_VARIABLE, TRIGGER_IS_TEXT_VARIABLE, TRIGGER_IS_VIDEO_VARIABLE } from '../../shared/builtin/steps';
import { INTERACTIVE_RUN_KEY, SIGNED_IN_RUN_KEY, SIGNED_IN_SITES_RUN_KEY, BOT_RUN_KEY } from './runContext';

const LINK_READING_STEPS: ReadonlySet<string> = new Set(['x_media', 'x_thread', 'youtube_info', 'youtube_download', 'youtube']);

function chosenInSettings(template: string, variables: readonly FlowVariable[], context: ReadonlyMap<string, string>): string[] {
  return splitTargets(template).flatMap((token) => {
    const variable = variables.find(({ type, key }) => type === 'chat' && token.replace(/\s/g, '') === `{{${FLOW_VAR_PREFIX}.${key}}}`);
    if (!variable || context.get(`${FLOW_VAR_PREFIX}.${variable.key}`) !== variable.value) return [];
    return splitTargets(variable.value).filter((target) => !target.includes('{{'));
  });
}

export async function resolveStepConfig(
  step: SkillInstance,
  context: Map<string, string>,
  flowId: string,
  botCommand = '',
  variables: readonly FlowVariable[] = [],
): Promise<Record<string, string>> {
  const resolvedConfig = interpolateConfig(step.config, context);
  if (step.type === 'js' || step.type === 'browser_js') {
    resolvedConfig.code = interpolateCode(step.config.code ?? '', context);
  }
  if (step.type === 'run') {
    resolvedConfig[RUN_ARGV_KEY] = JSON.stringify(resolveRunArgs(step.config.args ?? '', (text) => interpolate(text, context)));
  }
  if (step.type === 'shell') {
    const { command, env } = fillShellCommand(step.config.command ?? '', stepShell(resolvedConfig).syntax, (name) => context.get(name) ?? '');
    resolvedConfig.command = command;
    resolvedConfig[SHELL_ENV_KEY] = JSON.stringify(env);
  }
  if (step.type === 'browser') {
    resolvedConfig.url = interpolateBrowserUrls(step.config.url ?? '', context);
    if (parseJsonStringArray(step.config.url ?? '')) resolvedConfig.__urlRows = 'true';
  }
  if (step.type === 'bot') {
    const messageTemplate = step.config.message ?? '';
    const magicFile = await resolveMagicUploadFile(messageTemplate, context);
    if (magicFile) {
      const placeholderPattern = new RegExp(`\\{\\{\\s*${escapeRegExp(magicFile.variable)}\\s*\\}\\}`, 'g');
      const captionTemplate = messageTemplate.replace(placeholderPattern, '').trim();
      resolvedConfig.__magicUploadPath = magicFile.filePath;
      resolvedConfig.__magicUploadCaption = interpolate(captionTemplate, context).trim();
    }
    resolvedConfig.__originalChatIdsTemplate = botStepTargets(step.config);
    resolvedConfig.__chosenRecipients = JSON.stringify(chosenInSettings(botStepTargets(step.config), variables, context));
    resolvedConfig.__attachmentAllowlist = JSON.stringify(getProducedFiles(context));
    resolvedConfig.__triggerPlatform = context.get('bot.triggerPlatform') ?? '';
    resolvedConfig.__flowId = flowId;
    resolvedConfig.__botCommand = botCommand;
    resolvedConfig.__triggerUserId = context.get('bot.triggerUserId') ?? '';
    resolvedConfig.__triggerChatId = context.get('bot.triggerChatId') ?? '';
    resolvedConfig.__triggerMessageId = context.get('bot.triggerMessageId') ?? '';
    resolvedConfig.__triggerIsInput = context.get(TRIGGER_IS_INPUT_VARIABLE) ?? '';
    resolvedConfig.__triggerIsVideo = context.get(TRIGGER_IS_VIDEO_VARIABLE) ?? '';
    resolvedConfig.__triggerIsText = context.get(TRIGGER_IS_TEXT_VARIABLE) ?? '';
  }
  if (step.type === 'youtube_info' || step.type === 'youtube_download' || step.type === 'sticker_store') {
    resolvedConfig.__triggerPlatform = context.get('bot.triggerPlatform') ?? '';
    resolvedConfig.__triggerUserId = context.get('bot.triggerUserId') ?? '';
    resolvedConfig.__triggerChatId = context.get('bot.triggerChatId') ?? '';
  }
  if (step.type === 'sticker_store') {
    resolvedConfig.__triggerPremium = context.get('bot.triggerPremium') ?? '';
  }
  if (step.type === 'x_media') {
    resolvedConfig.__triggerPlatform = context.get('bot.triggerPlatform') ?? '';
  }
  if (step.type === 'x_media' || step.type === 'x_thread' || step.type === 'youtube_info' || step.type === 'youtube_download') {
    resolvedConfig.__interactive = context.get(INTERACTIVE_RUN_KEY) === '1' ? '1' : '';
  }
  if (LINK_READING_STEPS.has(step.type)) {
    const signIn = signInUseOf(context.get(SIGNED_IN_RUN_KEY));
    resolvedConfig.__signedIn = signIn === 'none' ? '' : signIn;
    resolvedConfig.__signedInSites = signIn === 'none' ? '' : signedInSitesOf(context.get(SIGNED_IN_SITES_RUN_KEY)).join(',');
  }
  if (step.type === 'mcp') {
    resolvedConfig.arguments = resolveMcpArguments(step.config.arguments ?? '', context);
    resolvedConfig.__botRun = context.get(BOT_RUN_KEY) === '1' ? '1' : '';
  }
  if (step.type === 'js') {
    const entries = Object.fromEntries(context);
    delete entries[PRODUCED_FILES_KEY];
    resolvedConfig.__contextJson = JSON.stringify(entries);
  }
  if (step.type === 'llm') {
    resolvedConfig.__flowId = flowId;
    resolvedConfig.useTools = step.config.useTools ?? '';
    resolvedConfig.skill = step.config.skill ?? '';
    resolvedConfig.__botRun = context.get(BOT_RUN_KEY) === '1' ? '1' : '';
    resolvedConfig.__attachmentAllowlist = JSON.stringify(getProducedFiles(context));
  }
  if (step.type === 'email_send') {
    resolvedConfig.__attachmentAllowlist = JSON.stringify(getProducedFiles(context));
  }
  if (step.type === 'line_send' || step.type === 'line_read' || step.type === 'bot') {
    resolvedConfig.__accountTemplate = step.config.account ?? '';
  }
  if (step.type === 'line_send') {
    resolvedConfig.__attachmentAllowlist = JSON.stringify(getProducedFiles(context));
    resolvedConfig.__toTemplate = step.config.to ?? '';
    resolvedConfig.__triggerUserId = context.get('bot.triggerUserId') ?? '';
    resolvedConfig.__triggerPlatform = context.get('bot.triggerPlatform') ?? '';
  }
  if (step.type === 'browser_open' || step.type === 'browser_close') {
    resolvedConfig.__flowId = flowId;
  }
  return resolvedConfig;
}
