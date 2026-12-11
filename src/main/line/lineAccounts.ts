import { isLineError } from './errors';
import { matchLineAccounts, resolveLineAccount, type LineAccountInfo } from './lineAccountResolve';
import { currentOfUser, pcIsCurrent, sameUserAs } from './lineSameUser';
import { LineService } from './lineService';
import { NativeBacking } from './nativeBacking';
import type { NativeAccountsReply, NativeFollowState, NativeSyncReply, NativeSyncRequest } from './nativeAccountsContract';
import { invalid } from './lineArgs';
import { LINE_SCOPE_ALL, pcInUse, type LineAccountsConfig } from '../../shared/lineAccountsConfig';

export interface LineAccountsDeps {
  nativeAccounts(): Promise<NativeAccountsReply>;
  pcFound(): Promise<boolean>;
  pcIdentity(): Promise<{ me: string; name: string } | null>;
  config(): Promise<LineAccountsConfig>;
  saveConfig(next: LineAccountsConfig): Promise<void>;
  pcService(): LineService;
  follows?(): Promise<NativeFollowState[]>;
  sync?(req: NativeSyncRequest): Promise<NativeSyncReply>;
  ensureFresh?(id: string): Promise<string[]>;
}

const PC_NAME = 'LINE for PC';

const NO_CORE = new Set(['NATIVE_CORE_UNAVAILABLE', 'UNSUPPORTED_PLATFORM']);

export interface LineScope {
  accounts: LineAccountInfo[];
  notes: string[];
  total: number;
  standIns: ReadonlyMap<string, LineAccountInfo>;
}

export class LineAccountRegistry {
  private readonly services = new Map<string, LineService>();
  private listProblem = '';

  constructor(private readonly deps: LineAccountsDeps) {}

  async list(): Promise<LineAccountInfo[]> {
    const pcFound = pcInUse(await this.deps.config()) && await this.deps.pcFound();
    const reply = await this.nativeList(pcFound);
    const natives: LineAccountInfo[] = (reply.accounts ?? []).map((a) => ({
      id: a.id,
      kind: 'native',
      me: a.me,
      email: a.email ?? '',
      name: a.name ?? '',
      label: a.label ?? '',
      handle: a.handle || a.label || a.email || a.id,
      signedOut: a.signedOut === true,
      conflict: false,
      ...(a.canRelogin ? { autoRelogin: a.autoRelogin === true } : {}),
      ...(a.ended ? { ended: true } : {}),
      ...(a.ended && a.reloginAt ? { reloginAt: a.reloginAt } : {}),
    }));
    if (!pcFound) return natives;
    const identity = await this.deps.pcIdentity();
    const label = reply.pcLabel ?? '';
    const me = identity?.me ?? '';
    const conflict = me !== '' && natives.some((a) => a.me === me);
    const pc: LineAccountInfo = {
      id: 'pc', kind: 'pc', me, email: '', name: identity?.name || PC_NAME, label, handle: label || 'pc', signedOut: false, conflict,
    };
    return [pc, ...natives.map((a) => (conflict && a.me === me ? { ...a, conflict: true } : a))];
  }

  async pcOff(): Promise<boolean> {
    return !pcInUse(await this.deps.config()) && await this.deps.pcFound();
  }

  async resolve(arg: string): Promise<LineAccountInfo> {
    return resolveLineAccount(arg, await this.list());
  }

  async inScope(arg?: string): Promise<LineScope> {
    const all = await this.list();
    const total = all.filter((a) => !a.signedOut).length;
    const notes = this.listProblem ? [`note: line-cli's own logins could not be listed (${this.listProblem}); reading LINE for PC only`] : [];
    const covering = async (accounts: LineAccountInfo[], more: string[] = []): Promise<LineScope> =>
      ({ accounts, notes: [...notes, ...more], total, standIns: await this.standIns(accounts, all) });
    if (arg?.trim()) {
      const one = currentOfUser(matchLineAccounts(arg, all), (a) => a.signedOut || a.ended === true);
      return covering([one ?? resolveLineAccount(arg, all)]);
    }
    const { scope } = await this.deps.config();
    if (scope === LINE_SCOPE_ALL) return covering(all);
    const chosen = all.find((a) => a.id === scope);
    if (chosen) {
      const one = await covering([chosen]);
      if (!chosen.signedOut || one.standIns.has(chosen.id)) return one;
    }
    return covering(all, [`note: the LINE account chosen with line_switch_account (${scope}) is no longer signed in here; reading every account`]);
  }

  private async standIns(accounts: readonly LineAccountInfo[], all: readonly LineAccountInfo[]): Promise<Map<string, LineAccountInfo>> {
    const out = new Map<string, LineAccountInfo>();
    for (const login of accounts) {
      const pc = login.kind === 'native' && login.signedOut ? sameUserAs(login, all) : undefined;
      if (pc?.kind !== 'pc') continue;
      try {
        const [now, kept] = await Promise.all([this.service(pc.id).status(), this.service(login.id).status()]);
        if (pcIsCurrent(now, kept)) out.set(login.id, pc);
      } catch {
      }
    }
    return out;
  }

  service(id: string): LineService {
    if (id === 'pc') return this.deps.pcService();
    let service = this.services.get(id);
    if (!service) {
      service = new LineService(new NativeBacking(id, this.deps.sync));
      this.services.set(id, service);
    }
    return service;
  }

  async setScope(arg: string): Promise<string> {
    const scope = arg.trim() === LINE_SCOPE_ALL ? LINE_SCOPE_ALL : (await this.resolve(arg)).id;
    await this.deps.saveConfig({ ...(await this.deps.config()), scope });
    return scope;
  }

  async scope(): Promise<string> {
    return (await this.deps.config()).scope;
  }

  async follows(): Promise<NativeFollowState[]> {
    return this.deps.follows ? this.deps.follows() : [];
  }

  async sync(req: NativeSyncRequest): Promise<NativeSyncReply> {
    if (!this.deps.sync) throw invalid('accounts signed in from Yobi cannot be synced here');
    return this.deps.sync(req);
  }

  async ensureFresh(id: string): Promise<string[]> {
    return this.deps.ensureFresh ? this.deps.ensureFresh(id) : [];
  }

  reset(): void {
    for (const service of this.services.values()) service.reset();
    this.services.clear();
  }

  private async nativeList(pcFound: boolean): Promise<NativeAccountsReply> {
    try {
      const reply = await this.deps.nativeAccounts();
      this.listProblem = '';
      return reply;
    } catch (err) {
      if (isLineError(err) && NO_CORE.has(err.code)) return {};
      if (!pcFound) throw err;
      this.listProblem = err instanceof Error ? err.message : String(err);
      return {};
    }
  }
}
