import { create } from 'zustand';
import { PAIR_TOKEN_PATTERN } from '../../../shared/yobiApi';
import type { WebPairRequest, WebSession } from '../../../shared/webApp';
import { isInstalledWebClient } from '../utils/webClient';
import { Refused, Unreachable, get, post } from './webApi';
import { keep, readKept } from './webKept';

export type WebLink = 'on' | 'away' | 'proxy';
export type SignInProblem = 'wrong' | 'over' | 'link' | 'login' | 'wait' | 'removed' | 'askOnly' | 'plain' | 'exposed' | 'failed';

interface SessionState {
  phase: 'starting' | 'signIn' | 'confirm' | 'in';
  link: WebLink;
  problem: SignInProblem | null;
  session: WebSession | null;
}

const TRY_AGAIN_MS = [500, 1_000, 2_000, 4_000] as const;

export const useWebSession = create<SessionState>(() => ({ phase: 'starting', link: 'on', problem: null, session: null }));

const ONE_TIME = new RegExp(`^#(pair|link|icon)=(${PAIR_TOKEN_PATTERN})$`);
const LEFT = 'yobi-web-left';
const BEEN_IN = 'yobi-web-in';
const OLD_KEY = 'yobi-phone-key';

function problemOf(code: string, carried = false): SignInProblem {
  if (carried && (code === 'pair_wrong' || code === 'pair_over')) return 'link';
  if (code === 'pair_wrong') return 'wrong';
  if (code === 'pair_over') return 'over';
  if (code === 'login_wrong') return 'login';
  if (code === 'login_wait') return 'wait';
  if (code === 'invalid_key') return 'removed';
  if (code === 'ask_only') return 'askOnly';
  return code === 'plain' || code === 'exposed' ? code : 'failed';
}

export function noteFailure(err: unknown): boolean {
  if (err instanceof Unreachable) {
    useWebSession.setState({ link: err.proxy ? 'proxy' : 'away' });
    return true;
  }
  if (err instanceof Refused && ['invalid_key', 'ask_only', 'plain', 'exposed'].includes(err.code)) {
    useWebSession.setState({ phase: 'signIn', session: null, link: 'on', problem: problemOf(err.code) });
  }
  return false;
}

async function enter(): Promise<void> {
  const session = await get<WebSession>('session');
  keep(LEFT, null);
  keep(BEEN_IN, '1');
  useWebSession.setState({ phase: 'in', session, link: 'on', problem: null });
}

export async function signIn(how: WebPairRequest): Promise<void> {
  try {
    await post('pair', how);
    settle();
    await enter();
  } catch (err: unknown) {
    if (noteFailure(err)) return;
    settle();
    useWebSession.setState({ phase: 'signIn', session: null, link: 'on', problem: err instanceof Refused ? problemOf(err.code, how.token !== undefined) : 'failed' });
  }
}

export async function answerLink(connectIt: boolean): Promise<void> {
  if (connectIt && waiting) return signIn({ token: waiting.token });
  settle();
  return connect();
}

async function answers(): Promise<boolean> {
  try {
    await get('session');
    return true;
  } catch (err: unknown) {
    if (!(err instanceof Unreachable)) return true;
    noteFailure(err);
    return false;
  }
}

export async function loadAnew(): Promise<void> {
  for (let tries = 0; !(await answers()); tries += 1) {
    await new Promise((resolve) => setTimeout(resolve, TRY_AGAIN_MS[Math.min(tries, TRY_AGAIN_MS.length - 1)]));
  }
  location.reload();
}

export function showIconToken(token: string | null): void {
  history.replaceState(history.state, '', `${location.pathname}${location.search}${token ? `#icon=${token}` : ''}`);
}

let waiting: { from: 'pair' | 'link' | 'icon'; token: string } | null = null;

function takeToken(): void {
  const found = ONE_TIME.exec(location.hash);
  if (!found) return;
  waiting = { from: found[1] as 'pair' | 'link' | 'icon', token: found[2] };
  if (waiting.from !== 'link') showIconToken(null);
}

function settle(): void {
  if (waiting?.from === 'link') showIconToken(null);
  waiting = null;
}

export function watchForLinks(): void {
  window.addEventListener('hashchange', () => {
    const found = ONE_TIME.exec(location.hash);
    if (found && found[1] !== 'icon') location.reload();
  });
}

export async function connect(): Promise<void> {
  takeToken();
  try {
    const old = readKept(OLD_KEY);
    if (old) {
      await post('pair', {}, { authorization: `Bearer ${old}` }).catch((err: unknown) => { if (err instanceof Unreachable) throw err; });
      keep(OLD_KEY, null);
    }
    if (waiting?.from === 'pair') {
      const { token } = waiting;
      await post('pair', { token });
      settle();
    }
    if (waiting?.from === 'link') {
      const session = await get<WebSession>('session').catch((err: unknown) => { if (err instanceof Unreachable) throw err; return null; });
      useWebSession.setState({ phase: 'confirm', session, link: 'on', problem: null });
      return;
    }
    await enter();
  } catch (err: unknown) {
    if (err instanceof Unreachable) {
      noteFailure(err);
      return;
    }
    const left = readKept(LEFT) !== null;
    const code = err instanceof Refused ? err.code : '';
    if (code === 'invalid_key' && !left && waiting?.from === 'icon' && isInstalledWebClient()) return signIn({ token: waiting.token });
    settle();
    useWebSession.setState({
      phase: 'signIn',
      session: null,
      link: 'on',
      problem: code === 'invalid_key' && (left || !readKept(BEEN_IN)) ? null : problemOf(code, true),
    });
  }
}

export async function signOut(): Promise<void> {
  try {
    await post('leave');
  } catch (err: unknown) {
    if (noteFailure(err)) return;
  }
  keep(LEFT, '1');
  keep(BEEN_IN, null);
  location.reload();
}
