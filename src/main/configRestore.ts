import { SOCKET_BOT_PLATFORMS } from '../shared/types';
import type { Config } from './configTypes';
import { decryptToken } from './configEncryption';
import { normalizeConfig, sameMailSignIn, LEGACY_MAIL_ACCOUNT_ID } from './configNormalizers';
import { carryCurrentGrantsIntoLegacyBackup, telegramAdminMirror } from './botPermissions/normalize';
import { restoredPeople } from './people/peopleConfig';
import { socketSecrets, liveSocketSection, sameByokHost } from './configSecretFields';

export function configFromBackup(rawConfig: Record<string, unknown>, config: Config): Config {
  const patched: Record<string, unknown> = { ...rawConfig };

  const rawTelegram = rawConfig.telegram;
  if (rawTelegram && typeof rawTelegram === 'object') {
    const telegramObj = rawTelegram as Record<string, unknown>;
    const enc = telegramObj.botTokenEncrypted;
    const hashEnc = telegramObj.apiHashEncrypted;
    patched.telegram = {
      ...telegramObj,
      ...('botTokenEncrypted' in telegramObj ? { botToken: decryptToken(typeof enc === 'string' ? enc : '') } : {}),
      ...('apiHashEncrypted' in telegramObj ? { apiHash: decryptToken(typeof hashEnc === 'string' ? hashEnc : '') } : {}),
    };
  }

  const rawMail = rawConfig.mailAccounts;
  const rawSmtp = rawConfig.smtp && typeof rawConfig.smtp === 'object' ? rawConfig.smtp as Record<string, unknown> : null;
  const legacyAddress = typeof rawSmtp?.user === 'string' ? rawSmtp.user.trim() : '';
  const backupHasMail = Array.isArray(rawMail) || Boolean(legacyAddress);
  if (Array.isArray(rawMail)) {
    patched.mailAccounts = rawMail.map((item) => {
      if (!item || typeof item !== 'object' || !('passwordEncrypted' in (item as Record<string, unknown>))) return item;
      const entry = item as Record<string, unknown>;
      return { ...entry, password: decryptToken(typeof entry.passwordEncrypted === 'string' ? entry.passwordEncrypted : '') };
    });
  } else if (rawSmtp && legacyAddress) {
    patched.mailAccounts = [{
      id: LEGACY_MAIL_ACCOUNT_ID,
      address: legacyAddress,
      smtp: { host: rawSmtp.host, port: rawSmtp.port },
      imap: rawConfig.imap,
      password: decryptToken(typeof rawSmtp.passwordEncrypted === 'string' ? rawSmtp.passwordEncrypted : ''),
    }];
    patched.mailDefaultId = LEGACY_MAIL_ACCOUNT_ID;
  }
  delete patched.smtp;
  delete patched.imap;

  const rawLine = rawConfig.line;
  if (rawLine && typeof rawLine === 'object'
    && ('channelAccessTokenEncrypted' in (rawLine as Record<string, unknown>)
      || 'channelSecretEncrypted' in (rawLine as Record<string, unknown>))) {
    const lineObj = rawLine as Record<string, unknown>;
    const laEnc = lineObj.channelAccessTokenEncrypted;
    const lsEnc = lineObj.channelSecretEncrypted;
    patched.line = {
      ...lineObj,
      channelAccessToken: decryptToken(typeof laEnc === 'string' ? laEnc : ''),
      channelSecret: decryptToken(typeof lsEnc === 'string' ? lsEnc : ''),
    };
  }

  for (const platform of SOCKET_BOT_PLATFORMS) {
    const section = rawConfig[platform];
    if (!section || typeof section !== 'object') continue;
    const obj = section as Record<string, unknown>;
    const decrypted = Object.fromEntries(socketSecrets(platform)
      .filter((field) => `${field}Encrypted` in obj)
      .map((field) => {
        const enc = obj[`${field}Encrypted`];
        return [field, decryptToken(typeof enc === 'string' ? enc : '')];
      }));
    patched[platform] = { ...obj, ...decrypted };
  }

  const rawByok = rawConfig.byokInstances;
  if (Array.isArray(rawByok)) {
    patched.byokInstances = rawByok.map((item) => {
      if (!item || typeof item !== 'object' || !('apiKeyEncrypted' in (item as Record<string, unknown>))) return item;
      const entry = item as Record<string, unknown>;
      return {
        ...entry,
        apiKey: decryptToken(typeof entry.apiKeyEncrypted === 'string' ? entry.apiKeyEncrypted : ''),
      };
    });
  }

  const telegramGrants = carryCurrentGrantsIntoLegacyBackup(patched.telegram, config.telegram.permissions);
  const lineGrants = carryCurrentGrantsIntoLegacyBackup(patched.line, config.line.permissions);
  patched.telegram = telegramGrants.value;
  patched.line = lineGrants.value;
  for (const platform of SOCKET_BOT_PLATFORMS) {
    if (platform in patched) patched[platform] = carryCurrentGrantsIntoLegacyBackup(patched[platform], config[platform].permissions).value;
  }

  const normalized = normalizeConfig(patched);
  if (telegramGrants.carried) {
    normalized.telegram.adminUserIds = telegramAdminMirror(
      normalized.telegram.permissions,
      normalized.telegram.pairing.pairedUsers.map((user) => user.userId),
    );
  }
  if (!backupHasMail) {
    normalized.mailAccounts = config.mailAccounts;
    normalized.mailDefaultId = config.mailDefaultId;
  }
  for (const account of normalized.mailAccounts) {
    if (account.password) continue;
    account.password = config.mailAccounts.find((existing) => sameMailSignIn(existing, account))?.password ?? '';
  }
  if (!normalized.telegram.botToken) normalized.telegram.botToken = config.telegram.botToken;
  if (!normalized.telegram.apiHash) {
    normalized.telegram.apiHash = config.telegram.apiHash;
    normalized.telegram.apiId = config.telegram.apiId;
  } else if (!normalized.telegram.apiId) {
    normalized.telegram.apiId = config.telegram.apiId;
  }
  if (!normalized.line.channelAccessToken) normalized.line.channelAccessToken = config.line.channelAccessToken;
  if (!normalized.line.channelSecret) normalized.line.channelSecret = config.line.channelSecret;
  for (const platform of SOCKET_BOT_PLATFORMS) {
    if (!(platform in rawConfig)) {
      Object.assign(normalized, { [platform]: config[platform] });
      continue;
    }
    for (const field of socketSecrets(platform)) {
      const restored = liveSocketSection(normalized, platform);
      if (!restored[field]) restored[field] = liveSocketSection(config, platform)[field] ?? '';
    }
  }
  if (!Array.isArray(rawByok)) {
    normalized.byokInstances = config.byokInstances;
  }
  for (const instance of normalized.byokInstances) {
    if (!instance.apiKey) {
      instance.apiKey = config.byokInstances.find((existing) => existing.id === instance.id && sameByokHost(existing, instance))?.apiKey ?? '';
    }
  }
  if (!Array.isArray(rawConfig.byokGroups)) {
    normalized.byokGroups = config.byokGroups;
  }
  if (!Array.isArray(rawConfig.mcpServers)) {
    normalized.mcpServers = config.mcpServers;
  }
  if (!Array.isArray(rawConfig.knowledgeBases)) {
    normalized.knowledgeBases = config.knowledgeBases;
  }
  if (!('downloadsKeep' in rawConfig)) {
    normalized.downloadsKeep = config.downloadsKeep;
  }
  if (!('botDownloadCap' in rawConfig)) {
    normalized.botDownloadCap = config.botDownloadCap;
  }
  if (!('botDownloadCaps' in rawConfig)) {
    normalized.botDownloadCaps = { ...config.botDownloadCaps };
  }
  if (!('linkAnalysis' in rawConfig)) {
    normalized.linkAnalysis = { ...config.linkAnalysis };
  }
  if (!('lineAccounts' in rawConfig)) {
    normalized.lineAccounts = { ...config.lineAccounts, bot: { ...config.lineAccounts.bot } };
  }
  normalized.agentTrustedCommands = config.agentTrustedCommands;
  normalized.agentAccess = config.agentAccess;
  normalized.netflixBrowser = config.netflixBrowser;
  normalized.yobiApi = config.yobiApi;
  normalized.people = restoredPeople(config.people, normalized.people);
  return normalized;
}
