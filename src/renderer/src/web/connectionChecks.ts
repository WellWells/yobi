export type ConnectionCheck = 'device' | 'tailscale' | 'network' | 'computer' | 'yobi' | 'proxy' | 'firewall';

function overTailscale(host: string): boolean {
  return /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) || host.endsWith('.ts.net');
}

export function connectionChecks({ proxy, online, host }: { proxy: boolean; online: boolean; host: string }): ConnectionCheck[] {
  if (!online) return ['device'];
  if (proxy) return ['yobi', 'proxy'];
  return [overTailscale(host) ? 'tailscale' : 'network', 'computer', 'yobi', 'firewall'];
}
