import * as os from 'node:os';

export const WINDOWS_SYSTEM_PATH =
  /^[a-z]:\/(windows|windows\.old|program files|program files \(x86\)|programdata|recovery|system volume information|config\.msi|boot|efi|\$[^/]*)(\/|$)/;

export function systemRoots(): string[] {
  if (process.platform === 'win32') {
    const env = process.env;
    return [
      env.SystemRoot ?? 'C:/Windows',
      env.ProgramFiles ?? 'C:/Program Files',
      env['ProgramFiles(x86)'] ?? 'C:/Program Files (x86)',
      env.ProgramData ?? 'C:/ProgramData',
    ];
  }
  return ['/etc', '/var', '/usr', '/bin', '/sbin', '/boot', '/proc', '/sys', '/dev', '/root',
    '/run', '/cores', '/net', '/Network',
    '/System', '/Library', '/private/etc', '/private/var'];
}

export const POSIX_SYSTEM_EXCEPTIONS: readonly string[] = ['/run/media'];

export function credentialDirs(): string[] {
  const h = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? `${h}/AppData/Roaming`;
    const localAppData = process.env.LOCALAPPDATA ?? `${h}/AppData/Local`;
    return [
      `${appData}/gcloud`, `${appData}/gnupg`, `${appData}/Microsoft/Credentials`,
      `${appData}/Microsoft/Protect`, `${appData}/Microsoft/Vault`, `${appData}/Microsoft/Crypto`,
      `${appData}/Microsoft/SystemCertificates`, `${appData}/Microsoft/Windows/PowerShell/PSReadLine`,
      `${localAppData}/Microsoft/Credentials`, `${localAppData}/Microsoft/Vault`,
      `${localAppData}/Microsoft/TokenBroker`, `${localAppData}/Microsoft/IdentityCache`,
      `${localAppData}/Google/Chrome/User Data`, `${localAppData}/Microsoft/Edge/User Data`,
      `${appData}/Mozilla/Firefox/Profiles`,
    ];
  }
  return [`${h}/Library/Keychains`, `${h}/Library/Application Support/Google/Chrome`];
}

export const CREDENTIAL_SEGMENTS: ReadonlySet<string> = new Set([
  'tdata', 'local storage', 'session storage', 'indexeddb',
]);

const NOTE = String.raw`(?:\.(?:txt|md|json|csv|tsv|xlsx?|docx?|rtf|ya?ml|toml|ini))?`;

export const CREDENTIAL_FILE_PATTERNS: readonly RegExp[] = [
  /^credentials(\.json)?$/,
  /^_netrc$/,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
  /^known_hosts$/,
  /^.*\.(pem|key|pfx|p12|p8|jks|keystore|ppk|asc|gpg|kdbx|kdb|ovpn|keychain|keychain-db|psafe3|opvault|1pif|1pux|publishsettings)$/,
  /^secrets?(\.(json|ya?ml|toml|ini|txt))?$/,
  /^service[-_]?account.*\.json$/,
  /^token(s)?(\.json)?$/,
  /^(?:access|refresh|id|auth)[-_]?tokens?(?:\.(?:json|txt))?$/,
  /^auth\.json$/,
  /^msal.*cache/,
  /^(?:.*[-_ ])?credentials?(?:\.[a-z0-9]+)?\.(?:json|csv|ya?ml|toml|ini|txt|xml)$/,
  /^(?:.*_)?accesskeys\.csv$/,
  /^client[-_]?secrets?(?:[-_.].*)?\.json$/,
  /^kubeconfig(?:\.ya?ml)?$|\.kubeconfig$/,
  /^wallet\.dat$/,
  /\.tfstate(?:\.backup)?$/, /\.tfvars$/,
  /^local state$/,
  /^login data(?: for account)?(?:-journal)?$/,
  /^web data$/,
  /^cookies(?:-journal|\.sqlite)?$/,
  /^key[34]\.db$/, /^logins\.json$/,
  /^sam$/, /^security$/, /^ntds\.dit$/,
  /^(sam|security|system|software)\.(sav|bak|old|hiv|log\d?)$/,
  /^(ntuser|usrclass)\.dat/,
  /^(pagefile|hiberfil|swapfile)\.sys$/, /^dumpstack\.log/,
  /^unattend(\.xml)?$/, /^sysprep\.inf$/,
  /^bitlocker recovery key/, /^bitwarden_export/, /^rclone\.conf$/, /^winscp\.ini$/,
  /^(sitemanager|recentservers)\.xml$/, /^loginusers\.vdf$/, /^ssfn/,
  new RegExp(String.raw`^(?:.*[-_ ])?(?:(?:api|secret|private)[-_ ]?keys?|keys|passwords?|passwd|(?:recovery|backup)[-_ ]?codes?|seed[-_ ]?phrase|mnemonic)${NOTE}$`),
  /^key(?:\.txt)?$/,
  new RegExp(String.raw`^.*(?:密碼|密码|金鑰|密鑰|密钥|私鑰|私钥|帳密|账密|助記詞|助记词)${NOTE}$`),
];

export const CONTENT_EXTENSIONS: ReadonlySet<string> = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'svg', 'ico', 'psd', 'ai',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'md', 'csv', 'tsv',
  'json', 'xml', 'yml', 'yaml', 'html', 'htm', 'epub', 'mobi',
  'mp3', 'm4a', 'wav', 'flac', 'aac', 'ogg', 'mp4', 'mkv', 'mov', 'avi', 'webm', 'wmv',
  'srt', 'ass', 'ssa', 'vtt', 'sbv', 'lrc',
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso', 'exe', 'msi', 'msix', 'msixbundle', 'apk', 'dmg',
  'dwg','dxf', 'step', 'stp', 'stl', 'gbr', 'kicad_pcb', 'kicad_sch',
]);

export const COMMAND_MARKERS: readonly { re: RegExp; reason: string }[] = [
  { re: /\bid_(rsa|dsa|ecdsa|ed25519)\b/i, reason: 'it names an ssh private key' },
  { re: /\bgit-credentials\b/i, reason: 'it names the git credential store' },
  { re: /\b(login data|local state)\b/i, reason: 'it names a browser credential store' },
  { re: /\bnetsh\b.*\bwlan\b.*\bshow\b.*\bprofile\b/i, reason: 'it exports wireless profiles, which can print network keys in clear text' },
  { re: /\bcmdkey\b|\bvaultcmd\b/i, reason: 'it reads the Windows Credential Manager' },
  { re: /\bProtectedData\b|\bCryptUnprotectData\b|\bUnprotect-CmsMessage\b/i, reason: 'it decrypts data Windows protects for the user (DPAPI)' },
  { re: /\bsecurity\b\s+(find-(generic|internet)-password|dump-keychain|export)\b/i, reason: 'it reads the macOS keychain' },
  { re: /\bsecret-tool\b\s+lookup\b/i, reason: 'it reads the system keyring' },
  { re: /\breg\b\s+(save|export)\b.*\bhk(lm|ey_local_machine)\\(sam|security|system)\b/i, reason: 'it exports a credential registry hive' },
  { re: /\bhk(lm|ey_local_machine)\\(sam|security)\b/i, reason: 'it reads a credential registry hive' },
  { re: /\bsystem32[\\/]config\b/i, reason: 'it reaches into the registry hive folder' },
  { re: /\b(lsass|mimikatz|procdump)\b/i, reason: 'it targets the authentication subsystem' },
  { re: /[\\/]etc[\\/](shadow|passwd|sudoers)\b/i, reason: 'it names a system credential file' },
];

export const SYSTEM_LITERALS: readonly { re: RegExp; reason: string }[] = [
  { re: /\b[a-z]:[\\/]windows[\\/]/i, reason: 'it writes to or reads the Windows directory' },
  { re: /\b[a-z]:[\\/]program files( \(x86\))?[\\/]/i, reason: 'it reaches into Program Files' },
  { re: /\bsystem32\b/i, reason: 'it reaches into System32' },
  { re: /\b%systemroot%|\b%windir%/i, reason: 'it reaches into the Windows directory' },
];
