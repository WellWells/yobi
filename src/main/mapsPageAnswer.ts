export interface MapsAnswer {
  status: number;
  text: string;
  finalUrl: string;
}

export interface PageQuestion {
  kind: 'place' | 'directions';
  about: string;
}

export function aboutPlace(featureId: string): string {
  return featureId.slice(featureId.indexOf(':') + 1);
}

const DEADLINE_MS = 12_000;
const ASK_AGAIN_MS = 1_000;
const STEP_MS = 50;
export const ANSWER_MAX_CHARS = 4_000_000;

export function pageAnswerScript({ kind, about }: PageQuestion, address?: string): string {
  return `(async () => {
  const deadline = Date.now() + ${DEADLINE_MS};
  const about = new RegExp(${JSON.stringify(about)});
  const tried = [];
  const asked = () => performance.getEntriesByType('resource').filter((e) => e.name.indexOf('/maps/preview/${kind}?') >= 0);
  const wanted = (e) => {
    const params = new URL(e.name).searchParams;
    return e.responseStatus === 200 && tried.indexOf(e.name) < 0 && !params.has('sig') && about.test(params.get('pb') || '');
  };
  const refused = () => location.pathname.indexOf('/sorry') === 0 || asked().some((e) => e.responseStatus === 429);
  performance.setResourceTimingBufferSize(2000);
  let wait = ${ASK_AGAIN_MS};
  let askAgainAt = 0;
  let retried = false;
  while (Date.now() < deadline) {
    if (refused()) return JSON.stringify({ status: 429, text: '', finalUrl: location.href });
    const entry = asked().find(wanted);
    if (entry) {
      const res = await fetch(entry.name, { credentials: 'omit' });
      if (!retried && (res.status === 400 || res.status >= 500)) {
        retried = true;
        continue;
      }
      tried.push(entry.name);
      const text = await res.text();
      const plain = res.status === 200 && text.indexOf(")]}'") === 0 && text.length <= ${ANSWER_MAX_CHARS};
      if (plain || res.status === 429) return JSON.stringify({ status: res.status, text, finalUrl: res.url });
    } else if (Date.now() >= askAgainAt) {
      history.pushState(null, '', ${address === undefined ? 'location.href' : JSON.stringify(address)});
      dispatchEvent(new PopStateEvent('popstate', { state: null }));
      askAgainAt = Date.now() + wait;
      wait *= 2;
    }
    await new Promise((r) => setTimeout(r, ${STEP_MS}));
  }
  return null;
})()`;
}

export function parsePageAnswer(raw: string | null): MapsAnswer | null {
  return raw ? JSON.parse(raw) as MapsAnswer : null;
}
