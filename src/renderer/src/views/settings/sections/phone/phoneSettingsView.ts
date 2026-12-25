import { fillTemplate } from '../../../../../../shared/fillTemplate';
import { YOBI_API_MCP_PATH } from '../../../../../../shared/yobiApi';
import type { IssuedYobiApiKey, YobiApiKeyView, YobiApiSnapshot } from '../../../../../../shared/yobiApi';
import type { hostPlatform } from '../../../../utils/hostPlatform';

type T = (key: string) => string;

export function spacedCode(code: string): string {
  return code.replace(/(\d{3})(?=\d)/g, '$1 ');
}

export function addressOptions(settings: YobiApiSnapshot, t: T): { value: string; label: string }[] {
  const options = settings.addresses.map(({ address, kind }) => ({
    value: address,
    label: fillTemplate(t(`settings.api.address.${kind}`), { address }),
  }));
  return options.some((option) => option.value === settings.host)
    ? options
    : [...options, { value: settings.host, label: fillTemplate(t('settings.api.address.away'), { address: settings.host }) }];
}

export function keyAccessLabel({ kind, access }: YobiApiKeyView, t: T, person = ''): string {
  if (access === 'member') return fillTemplate(t('settings.phoneKeys.member'), { name: person });
  if (kind === 'program') return t('settings.phoneKeys.program');
  return t(access === 'full' ? 'settings.phoneKeys.full' : 'settings.phoneKeys.ask');
}

export function exampleRequest({ askUrl, key }: IssuedYobiApiKey, question: string, platform: typeof hostPlatform): string {
  const text = question.replace(/[^\p{L}\p{M}\p{N} ,.?，。？、]/gu, '');
  if (platform === 'win32') {
    return `powershell -NoProfile -Command "Invoke-RestMethod ${askUrl} -Method Post`
      + ` -ContentType 'application/json; charset=utf-8' -Headers @{Authorization='Bearer ${key}'}`
      + ` -Body (@{text='${text}'} | ConvertTo-Json)"`;
  }
  return `curl ${askUrl} -H 'Content-Type: application/json' -H 'Authorization: Bearer ${key}' -d '${JSON.stringify({ text })}'`;
}

function mcpUrl({ askUrl }: IssuedYobiApiKey): string {
  return new URL(YOBI_API_MCP_PATH, askUrl).href;
}

export function claudeCodeCommand(issued: IssuedYobiApiKey): string {
  return `claude mcp add --scope user --transport http yobi ${mcpUrl(issued)} --header "Authorization: Bearer ${issued.key}"`;
}

export function codexConfig(issued: IssuedYobiApiKey): string {
  return [
    '[mcp_servers.yobi]',
    `url = "${mcpUrl(issued)}"`,
    `http_headers = { Authorization = "Bearer ${issued.key}" }`,
    'tool_timeout_sec = 1800',
  ].join('\n');
}
