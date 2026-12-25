import { bindAgentAccess } from './flow/agent/agentAccess';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { openStoreWithRecovery } from './configStore';
import { repairStoredShape } from './configShapeRepair';
import { SOCKET_BOT_PLATFORMS, hasSocketBotSecrets, isSocketBotPlatform } from '../shared/types';
import type { HiddenSources, SecretFailure, SecretScope, SocketBotPlatform } from '../shared/types';
import { defaultStored } from './configTypes';
import type {
  Config, LineConfig, StoredByokInstance, StoredConfig, StoredLineConfig, StoredMailAccount, StoredTelegramConfig, TelegramConfig,
} from './configTypes';
import { decryptTokenChecked, encryptSecret, openSecrets, sealedToken, trackSecretWrite } from './configEncryption';
import { getConfigDir, getConfigPath } from './configPaths';
import { clearAllSecretFailures, clearSecretFailures, getSecretHealth, recordSecretFailure } from './secretHealth';
import {
  normalizeConfig,
  normalizeCaptureSettings,
  normalizeQuickExport,
  normalizeShareSettings,
  normalizeHiddenSources,
  normalizeNotifyEvents,
  normalizePromptPreferences,
  normalizeGeminiModelChoice,
  normalizeClaudeModelChoice,
  normalizeChatgptModelChoice,
  normalizePerplexityModelChoice,
  normalizeByokInstances,
  normalizeLine,
  normalizeDiscord,
  normalizeSlack,
  normalizeLineSelf,
  normalizeMailAccounts,
  migrateLegacyMailAccount,
  sameMailSignIn,
  deserializePairingConfig,
} from './configNormalizers';
import { socketSecrets, storedSocketSection, liveSocketSection, sameByokHost } from './configSecretFields';
import { configFromBackup } from './configRestore';
import { resetMissingModels } from './configMissingModels';

function migrateProviderCommandsIfNeeded(dir: string): void {
  const configPath = path.join(dir, 'config.json');
  if (!existsSync(configPath)) return;
  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    if ('providerCommands' in raw) return;
    const telegram = raw.telegram;
    if (!telegram || typeof telegram !== 'object') return;
    const legacy = (telegram as Record<string, unknown>).providerCommands;
    if (!legacy || typeof legacy !== 'object') return;
    delete (telegram as Record<string, unknown>).providerCommands;
    raw.providerCommands = legacy;
    writeFileSync(configPath, JSON.stringify(raw, null, 2), 'utf8');
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'unknown migration error';
    console.warn(`[config] failed to hoist providerCommands: ${message}`);
  }
}

const configDir = getConfigDir();
migrateProviderCommandsIfNeeded(configDir);

const { regionHotkey: _regionDefault, targetUrl: _targetDefault, ...storeDefaults } = defaultStored;
const store = openStoreWithRecovery<StoredConfig>('config', configDir, storeDefaults as StoredConfig);

function repairStoredShapeIfNeeded(): void {
  const result = repairStoredShape(store.store as Record<string, unknown>, defaultStored);
  if (!result) return;
  store.store = result.repaired;
  console.warn(`[config] repaired malformed field(s) in config.json: ${result.fields.join(', ')}`);
}

repairStoredShapeIfNeeded();

function migrateLegacyMailAccountIfNeeded(): void {
  const migrated = migrateLegacyMailAccount(store.store as StoredConfig);
  if (migrated) store.store = migrated;
}

migrateLegacyMailAccountIfNeeded();

function buildConfigFromStore(): Config {
  const stored = store.store as StoredConfig & {
    telegram: StoredTelegramConfig & { botToken?: string };
  };
  const {
    telegram: { botTokenEncrypted: _enc, apiHashEncrypted: _hashEnc, ...telegramRest },
    line: { channelAccessTokenEncrypted: _laEnc, channelSecretEncrypted: _lsEnc, ...lineRest },
    byokInstances: storedByok,
    mailAccounts: storedMail,
    ...rest
  } = stored;
  const saved = normalizeConfig({
    ...rest,
    telegram: { ...telegramRest, botToken: '', apiHash: '' },
    line: { ...lineRest, channelAccessToken: '', channelSecret: '' },
    byokInstances: (storedByok ?? []).map(({ apiKeyEncrypted: _keyEnc, ...instRest }) => ({ ...instRest, apiKey: '' })),
    mailAccounts: (storedMail ?? []).map(({ passwordEncrypted: _pwEnc, ...accountRest }) => ({ ...accountRest, password: '' })),
  });
  return { ...saved, ...resetMissingModels(saved) };
}

let regionHotkeyFilled = typeof (store.store as Partial<StoredConfig>).regionHotkey !== 'string';
let chatTargetFilled = typeof (store.store as Partial<StoredConfig>).targetUrl !== 'string';

const config: Config = buildConfigFromStore();
bindAgentAccess(() => config.agentAccess);

function regionHotkeyFilledIn(): boolean {
  return regionHotkeyFilled;
}

function settleRegionHotkey(regionHotkey: string): void {
  regionHotkeyFilled = false;
  saveConfig({ regionHotkey });
}

function chatTargetFilledIn(): boolean {
  return chatTargetFilled;
}

function settleChatTarget(targetUrl: string): void {
  chatTargetFilled = false;
  config.targetUrl = targetUrl;
  saveConfig({ targetUrl });
}

function unsettleChatTarget(): void {
  chatTargetFilled = true;
}

function readSecret(stored: string, at: SecretFailure): string {
  const suffix = at.label ? ` (${at.label})` : '';
  const result = decryptTokenChecked(stored, `${at.scope}.${at.field}${suffix}`);
  if (result.failed) recordSecretFailure(at);
  else clearSecretFailures(at.scope, at.id, at.field);
  return result.value;
}

function initSocketSecrets(stored: StoredConfig): void {
  for (const platform of SOCKET_BOT_PLATFORMS) {
    if (!hasSocketBotSecrets(platform)) continue;
    const section = storedSocketSection(stored, platform);
    for (const field of socketSecrets(platform)) {
      liveSocketSection(config, platform)[field] = readSecret(section[`${field}Encrypted`] ?? '', { scope: platform, id: '', field, label: '' });
    }
  }
}

function storedSocketConfig<P extends SocketBotPlatform>(platform: P, merged: Config[P], previous: StoredConfig | undefined): StoredConfig[P] {
  const plain = { ...(merged as unknown as Record<string, unknown>) };
  if (!hasSocketBotSecrets(platform)) return plain as unknown as StoredConfig[P];
  const before = storedSocketSection(previous, platform);
  for (const field of socketSecrets(platform)) {
    const plaintext = typeof plain[field] === 'string' ? plain[field] as string : '';
    delete plain[field];
    plain[`${field}Encrypted`] = writeSecret(plaintext, before[`${field}Encrypted`] ?? '', { scope: platform, id: '', field, label: '' });
  }
  return plain as unknown as StoredConfig[P];
}

async function initSensitiveConfig(): Promise<void> {
  await openSecrets(store.store);
  const stored = store.store as StoredConfig;
  initSocketSecrets(stored);
  config.telegram.botToken = readSecret(
    stored.telegram?.botTokenEncrypted ?? '',
    { scope: 'telegram', id: '', field: 'botToken', label: '' },
  );
  config.telegram.apiHash = readSecret(
    stored.telegram?.apiHashEncrypted ?? '',
    { scope: 'telegram', id: '', field: 'apiHash', label: '' },
  );

  const storedMail = stored.mailAccounts ?? [];
  for (const account of config.mailAccounts) {
    account.password = readSecret(
      storedMail.find((entry) => entry.id === account.id)?.passwordEncrypted ?? '',
      { scope: 'smtp', id: account.id, field: 'password', label: account.address },
    );
  }

  config.line.channelAccessToken = readSecret(
    stored.line?.channelAccessTokenEncrypted ?? '',
    { scope: 'line', id: '', field: 'channelAccessToken', label: '' },
  );
  config.line.channelSecret = readSecret(
    stored.line?.channelSecretEncrypted ?? '',
    { scope: 'line', id: '', field: 'channelSecret', label: '' },
  );

  const storedByok = stored.byokInstances ?? [];
  for (const instance of config.byokInstances) {
    const storedInstance = storedByok.find((entry) => entry.id === instance.id);
    instance.apiKey = readSecret(
      storedInstance?.apiKeyEncrypted ?? '',
      { scope: 'byok', id: instance.id, field: 'apiKey', label: instance.name },
    );
  }
}

function clearStoredSecret(scope: SecretScope, id: string, field: string): void {
  const current = store.store;

  if (scope === 'telegram' && field === 'apiHash') {
    store.store = { ...current, telegram: { ...current.telegram, apiHashEncrypted: '' } } as StoredConfig;
    config.telegram.apiHash = '';
  } else if (scope === 'telegram') {
    store.store = { ...current, telegram: { ...current.telegram, botTokenEncrypted: '' } } as StoredConfig;
    config.telegram.botToken = '';
  }

  if (scope === 'line') {
    const emptied = field === 'channelSecret'
      ? { channelSecretEncrypted: '' }
      : { channelAccessTokenEncrypted: '' };
    store.store = { ...current, line: { ...current.line, ...emptied } } as StoredConfig;
    if (field === 'channelSecret') config.line.channelSecret = '';
    else config.line.channelAccessToken = '';
  }

  if (isSocketBotPlatform(scope) && socketSecrets(scope).includes(field)) {
    store.store = { ...current, [scope]: { ...storedSocketSection(current, scope), [`${field}Encrypted`]: '' } } as StoredConfig;
    liveSocketSection(config, scope)[field] = '';
  }

  if (scope === 'smtp') {
    store.store = {
      ...current,
      mailAccounts: (current.mailAccounts ?? []).map((entry) => (entry.id === id ? { ...entry, passwordEncrypted: '' } : entry)),
    } as StoredConfig;
    const account = config.mailAccounts.find((entry) => entry.id === id);
    if (account) account.password = '';
  }

  if (scope === 'byok') {
    store.store = {
      ...current,
      byokInstances: (current.byokInstances ?? []).map((entry) => (
        entry.id === id ? { ...entry, apiKeyEncrypted: '' } : entry
      )),
    } as StoredConfig;
    const instance = config.byokInstances.find((entry) => entry.id === id);
    if (instance) instance.apiKey = '';
  }

  clearSecretFailures(scope, id, field);
}

async function reEncryptSensitiveConfig(): Promise<void> {
  const plaintexts = [
    config.telegram.botToken,
    config.telegram.apiHash,
    config.line.channelAccessToken,
    config.line.channelSecret,
    ...config.mailAccounts.map((account) => account.password),
    ...config.byokInstances.map((instance) => instance.apiKey),
    ...SOCKET_BOT_PLATFORMS.flatMap((platform) => socketSecrets(platform).map((field) => liveSocketSection(config, platform)[field] ?? '')),
  ];
  await Promise.all([...new Set(plaintexts.filter(Boolean))].map((plaintext) => encryptSecret(plaintext, { fresh: true })));
  const fresh = (plaintext: string | undefined, stored: string): string => (plaintext ? sealedToken(plaintext) ?? stored : stored);
  const current = store.store;
  store.store = {
    ...current,
    telegram: {
      ...current.telegram,
      botTokenEncrypted: fresh(config.telegram.botToken, current.telegram.botTokenEncrypted),
      apiHashEncrypted: fresh(config.telegram.apiHash, current.telegram.apiHashEncrypted),
    },
    line: {
      ...current.line,
      channelAccessTokenEncrypted: fresh(config.line.channelAccessToken, current.line.channelAccessTokenEncrypted),
      channelSecretEncrypted: fresh(config.line.channelSecret, current.line.channelSecretEncrypted),
    },
    mailAccounts: (current.mailAccounts ?? []).map((entry) => ({
      ...entry,
      passwordEncrypted: fresh(config.mailAccounts.find((account) => account.id === entry.id)?.password, entry.passwordEncrypted),
    })),
    byokInstances: (current.byokInstances ?? []).map((entry) => ({
      ...entry,
      apiKeyEncrypted: fresh(config.byokInstances.find((instance) => instance.id === entry.id)?.apiKey, entry.apiKeyEncrypted),
    })),
    ...Object.fromEntries(SOCKET_BOT_PLATFORMS.filter((platform) => current[platform] !== undefined).map((platform) => {
      const section = { ...storedSocketSection(current, platform) };
      for (const field of socketSecrets(platform)) {
        const plaintext = liveSocketSection(config, platform)[field];
        if (plaintext) section[`${field}Encrypted`] = fresh(plaintext, section[`${field}Encrypted`] ?? '');
      }
      return [platform, section];
    })),
  } as StoredConfig;
}

const sealingForSave = new Set<string>();

function sealOrKeep(plaintext: string, keep: string): string {
  const stored = sealedToken(plaintext);
  if (stored !== null) return stored;
  if (!sealingForSave.has(plaintext)) {
    sealingForSave.add(plaintext);
    void trackSecretWrite(encryptSecret(plaintext)
      .then(() => saveConfig({}))
      .catch((err: unknown) => console.warn(`[config] could not save an encrypted secret: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => sealingForSave.delete(plaintext)));
  }
  return keep;
}

function writeSecret(plaintext: string, previousEncrypted: string, at: SecretFailure): string {
  if (!plaintext) return previousEncrypted;
  clearSecretFailures(at.scope, at.id, at.field);
  return sealOrKeep(plaintext, previousEncrypted);
}

function saveConfig(cfg: Partial<Config>): void {
  writeConfig(cfg);
  const reset = resetMissingModels(config);
  if (Object.keys(reset).length > 0) writeConfig(reset);
}

function writeConfig(cfg: Partial<Config>): void {
  const {
    telegram: partialTelegram, line: partialLine, discord: partialDiscord, slack: partialSlack, lineSelf: partialLineSelf,
    byokInstances: partialByok, mailAccounts: partialMail, ...nonSensitivePartial
  } = cfg;

  const mergedMail = partialMail !== undefined ? normalizeMailAccounts(partialMail) : config.mailAccounts;
  const mergedBase = normalizeConfig({
    ...config,
    ...nonSensitivePartial,
    telegram: config.telegram,
    line: config.line,
    discord: config.discord,
    slack: config.slack,
    lineSelf: config.lineSelf,
    byokInstances: config.byokInstances,
    mailAccounts: mergedMail,
  });
  const {
    telegram: _ignoredTelegram, line: _ignoredLine, discord: _ignoredDiscord, slack: _ignoredSlack, lineSelf: _ignoredLineSelf,
    byokInstances: _ignoredByok, mailAccounts: _ignoredMail, ...storedBase
  } = mergedBase;

  const mergedDiscord = partialDiscord !== undefined ? normalizeDiscord({ ...config.discord, ...partialDiscord }) : config.discord;
  const mergedSlack = partialSlack !== undefined ? normalizeSlack({ ...config.slack, ...partialSlack }) : config.slack;
  const mergedLineSelf = partialLineSelf !== undefined ? normalizeLineSelf({ ...config.lineSelf, ...partialLineSelf }) : config.lineSelf;

  const mergedTelegram = partialTelegram !== undefined
    ? deserializePairingConfig({ ...config.telegram, ...partialTelegram })
    : config.telegram;
  const { botToken, apiHash, ...telegramWithoutToken } = mergedTelegram;
  const previousStoredTelegram = store.store.telegram;
  const telegramTokenEncrypted = writeSecret(
    botToken,
    previousStoredTelegram?.botTokenEncrypted ?? '',
    { scope: 'telegram', id: '', field: 'botToken', label: '' },
  );
  const telegramApiHashEncrypted = writeSecret(
    apiHash,
    previousStoredTelegram?.apiHashEncrypted ?? '',
    { scope: 'telegram', id: '', field: 'apiHash', label: '' },
  );

  const mergedLine = partialLine !== undefined
    ? normalizeLine({ ...config.line, ...partialLine })
    : config.line;
  const previousStoredLine = store.store.line;
  const { channelAccessToken, channelSecret, ...lineWithoutSecrets } = mergedLine;
  const storedLine: StoredLineConfig = {
    ...lineWithoutSecrets,
    channelAccessTokenEncrypted: writeSecret(
      channelAccessToken,
      previousStoredLine?.channelAccessTokenEncrypted ?? '',
      { scope: 'line', id: '', field: 'channelAccessToken', label: '' },
    ),
    channelSecretEncrypted: writeSecret(
      channelSecret,
      previousStoredLine?.channelSecretEncrypted ?? '',
      { scope: 'line', id: '', field: 'channelSecret', label: '' },
    ),
  };

  const previousStoredMail = store.store.mailAccounts ?? [];
  const storedMail: StoredMailAccount[] = mergedMail.map(({ password, ...accountRest }) => ({
    ...accountRest,
    passwordEncrypted: writeSecret(
      password,
      previousStoredMail.find((entry) => entry.id === accountRest.id && sameMailSignIn(entry, accountRest))?.passwordEncrypted ?? '',
      { scope: 'smtp', id: accountRest.id, field: 'password', label: accountRest.address },
    ),
  }));

  const mergedByok = partialByok !== undefined
    ? normalizeByokInstances(partialByok)
    : config.byokInstances;
  const previousStoredByok = store.store.byokInstances ?? [];
  const storedByok: StoredByokInstance[] = mergedByok.map(({ apiKey, ...instanceRest }) => ({
    ...instanceRest,
    apiKeyEncrypted: writeSecret(
      apiKey,
      previousStoredByok.find((entry) => entry.id === instanceRest.id && sameByokHost(entry, instanceRest))?.apiKeyEncrypted ?? '',
      { scope: 'byok', id: instanceRest.id, field: 'apiKey', label: instanceRest.name },
    ),
  }));

  for (const failure of getSecretHealth().failures) {
    if (failure.scope === 'byok' && !mergedByok.some((instance) => instance.id === failure.id)) clearSecretFailures('byok', failure.id);
    if (failure.scope === 'smtp' && !mergedMail.some((account) => account.id === failure.id)) clearSecretFailures('smtp', failure.id);
  }

  store.store = {
    ...storedBase,
    telegram: {
      ...telegramWithoutToken,
      botTokenEncrypted: telegramTokenEncrypted,
      apiHashEncrypted: telegramApiHashEncrypted,
    },
    line: storedLine,
    discord: storedSocketConfig('discord', mergedDiscord, store.store),
    slack: storedSocketConfig('slack', mergedSlack, store.store),
    lineSelf: storedSocketConfig('lineSelf', mergedLineSelf, store.store),
    byokInstances: storedByok,
    mailAccounts: storedMail,
  } as StoredConfig;

  Object.assign(config, {
    ...mergedBase,
    telegram: mergedTelegram,
    line: mergedLine,
    discord: mergedDiscord,
    slack: mergedSlack,
    lineSelf: mergedLineSelf,
    byokInstances: mergedByok,
    mailAccounts: mergedMail,
  });
}

function wipeSensitiveConfig(): void {
  const current = store.store;
  store.store = {
    ...current,
    telegram: { ...current.telegram, botTokenEncrypted: '', apiHashEncrypted: '' },
    line: { ...current.line, channelAccessTokenEncrypted: '', channelSecretEncrypted: '' },
    mailAccounts: (current.mailAccounts ?? []).map((account) => ({ ...account, passwordEncrypted: '' })),
    byokInstances: (current.byokInstances ?? []).map((instance) => ({ ...instance, apiKeyEncrypted: '' })),
    ...Object.fromEntries(SOCKET_BOT_PLATFORMS.map((platform) => [platform, {
      ...storedSocketSection(current, platform),
      ...Object.fromEntries(socketSecrets(platform).map((field) => [`${field}Encrypted`, ''])),
    }])),
  } as StoredConfig;
  for (const platform of SOCKET_BOT_PLATFORMS) {
    for (const field of socketSecrets(platform)) liveSocketSection(config, platform)[field] = '';
  }
  config.telegram.botToken = '';
  config.telegram.apiHash = '';
  config.line.channelAccessToken = '';
  config.line.channelSecret = '';
  for (const account of config.mailAccounts) account.password = '';
  for (const instance of config.byokInstances) instance.apiKey = '';
  clearAllSecretFailures();
}

function getDefaultConfig(): Config {
  const { telegram: { botTokenEncrypted: _enc, apiHashEncrypted: _hashEnc, ...telegramRest }, ...rest } = defaultStored;
  return normalizeConfig({ ...rest, telegram: { ...telegramRest, botToken: '', apiHash: '' } });
}

async function importConfigFromJson(raw: unknown): Promise<Config | null> {
  if (!raw || typeof raw !== 'object') return null;
  const rawConfig = raw as Record<string, unknown>;
  const hasKnownField = [
    'targetUrl',
    'hotkey',
    'locale',
    'theme',
    'telegram',
    'promptPreferences',
    'responseTimeout',
  ].some((key) => key in rawConfig);
  if (!hasKnownField) return null;
  await openSecrets(rawConfig);
  const normalized = configFromBackup(rawConfig, config);
  saveConfig(normalized);
  regionHotkeyFilled = typeof rawConfig.regionHotkey !== 'string';
  return config;
}

function getHiddenSources(): HiddenSources {
  return {
    providers: config.hiddenProviders,
    byokIds: config.hiddenByokIds,
    byokGroupIds: config.hiddenByokGroupIds,
  };
}

export {
  config,
  saveConfig,
  regionHotkeyFilledIn,
  settleRegionHotkey,
  chatTargetFilledIn,
  settleChatTarget,
  unsettleChatTarget,
  getHiddenSources,
  wipeSensitiveConfig,
  getDefaultConfig,
  getConfigDir,
  getConfigPath,
  importConfigFromJson,
  initSensitiveConfig,
  reEncryptSensitiveConfig,
  clearStoredSecret,
  normalizePromptPreferences,
  normalizeCaptureSettings,
  normalizeQuickExport,
  normalizeShareSettings,
  normalizeHiddenSources,
  normalizeNotifyEvents,
  normalizeGeminiModelChoice,
  normalizeClaudeModelChoice,
  normalizeChatgptModelChoice,
  normalizePerplexityModelChoice,
};
export type { Config, TelegramConfig, LineConfig };
