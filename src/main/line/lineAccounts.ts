import { isLineError } from './errors';
import { matchLineAccounts } from '../../shared/lineAccountMatch';
import { resolveLineAccount, type LineAccountInfo } from './lineAccountResolve';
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
  pcSignedOut?(): Promise<boolean>;
}

export interface PcNow {
  signedOut: boolean;
  login?: LineAccountInfo;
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

  constructor(private readonly deps: LineAccountsDeps) {}

  async list(): Promise<LineAccountInfo[]> {
    return (await this.listed()).accounts;
  }

  async listWhole(): Promise<LineAccountInfo[]> {
    const { accounts, problem } = await this.listed();
    if (problem) throw new Error(problem);
    return accounts;
  }

  private async listed(): Promise<{ accounts: LineAccountInfo[]; problem: string }> {
    const pcFound = pcInUse(await this.deps.config()) && await this.deps.pcFound();
    const { reply, problem } = await this.nativeList(pcFound);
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
    if (!pcFound) return { accounts: natives, problem };
    const identity = await this.deps.pcIdentity();
    const label = reply.pcLabel ?? '';
    const me = identity?.me ?? '';
    const conflict = me !== '' && natives.some((a) => a.me === me);
    const pc: LineAccountInfo = {
      id: 'pc', kind: 'pc', me, email: '', name: identity?.name || PC_NAME, label, handle: label || 'pc', signedOut: false, conflict,
    };
    return { accounts: [pc, ...natives.map((a) => (conflict && a.me === me ? { ...a, conflict: true } : a))], problem };
  }

  async pcOff(): Promise<boolean> {
    return !pcInUse(await this.deps.config()) && await this.deps.pcFound();
  }

  async resolve(arg: string): Promise<LineAccountInfo> {
    return resolveLineAccount(arg, await this.list());
  }

  async inScope(arg?: string): Promise<LineScope> {
    const { accounts: all, problem } = await this.listed();
    const total = all.filter((a) => !a.signedOut).length;
    const notes = problem ? [`note: line-cli's own logins could not be listed (${problem}); reading LINE for PC only`] : [];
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
    for (const info of accounts) {
      const other = info.kind === 'pc' ? (await this.pcNow(all)).login : await this.pcFor(info, all);
      if (other) out.set(info.id, other);
    }
    return out;
  }

  private async pcFor(login: LineAccountInfo, all: readonly LineAccountInfo[]): Promise<LineAccountInfo | undefined> {
    const pc = login.signedOut ? sameUserAs(login, all) : undefined;
    if (pc?.kind !== 'pc') return undefined;
    try {
      const [now, kept] = await Promise.all([this.service(pc.id).status(), this.service(login.id).status()]);
      return pcIsCurrent(now, kept) && !(await this.pcSignedOut()) ? pc : undefined;
    } catch {
      return undefined;
    }
  }

  async pcNow(listed?: readonly LineAccountInfo[]): Promise<PcNow> {
    const all = listed ?? await this.list();
    const pc = all.find((a) => a.kind === 'pc');
    if (!pc) return { signedOut: false };
    const signedOut = await this.pcSignedOut();
    const login = sameUserAs(pc, all);
    if (!login || login.signedOut) return { signedOut };
    if (!signedOut) return !login.ended && await this.followed(login.id) ? { signedOut, login } : { signedOut };
    if (login.ended && !login.autoRelogin) return { signedOut };
    try {
      await this.ensureFresh(login.id);
      return { signedOut, login };
    } catch {
      return { signedOut };
    }
  }

  async pcSignedOut(): Promise<boolean> {
    return this.deps.pcSignedOut ? this.deps.pcSignedOut().catch(() => false) : false;
  }

  private async followed(id: string): Promise<boolean> {
    const follows = await this.follows().catch(() => []);
    return follows.some((f) => f.account === id && f.running && !f.ended);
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

  private async nativeList(pcFound: boolean): Promise<{ reply: NativeAccountsReply; problem: string }> {
    try {
      return { reply: await this.deps.nativeAccounts(), problem: '' };
    } catch (err) {
      if (isLineError(err) && NO_CORE.has(err.code)) return { reply: {}, problem: '' };
      if (!pcFound) throw err;
      return { reply: {}, problem: (err instanceof Error ? err.message : String(err)) || 'unknown error' };
    }
  }
}
