import type { WebContents } from 'electron';
import { providerFromUrl } from '../../shared/types';
import type { Provider } from '../../shared/types';
import { PAGE_STOP_FLAG } from './common';
import { GEMINI_STOP_SELECTOR } from './geminiReadScript';
import { CLAUDE_STOP_SELECTOR } from './claudeSendScript';
import { PPLX_STOP_ICON_ID, pplxInComposerBox } from './perplexityReadScript';
import { DEEPSEEK_DISABLED_CLASS, DEEPSEEK_INPUT_SELECTOR, DEEPSEEK_SEND_SELECTOR } from './deepseekSendScript';

const CHATGPT_STOP_BUTTON_SELECTOR = 'button[data-testid="stop-button"]';

function clickExpression(findStop: string): string {
  return `(function () {
  window[${JSON.stringify(PAGE_STOP_FLAG)}] = Date.now();
  function usable(b) { return !!b && !b.disabled && b.getAttribute('aria-disabled') !== 'true'; }
  var stop = (function () { ${findStop} })();
  if (!usable(stop)) return false;
  stop.click();
  return true;
})()`;
}

export const STOP_GENERATION_SCRIPTS: Record<Provider, string> = {
  gemini: clickExpression(`
    var hit = document.querySelector(${JSON.stringify(GEMINI_STOP_SELECTOR)});
    return hit ? (hit.closest('button') || hit) : null;`),
  chatgpt: clickExpression(`
    return document.querySelector(${JSON.stringify(CHATGPT_STOP_BUTTON_SELECTOR)});`),
  perplexity: clickExpression(`
    var uses = document.querySelectorAll(${JSON.stringify(pplxInComposerBox('button use'))});
    for (var i = 0; i < uses.length; i++) {
      var href = uses[i].getAttribute('href') || uses[i].getAttribute('xlink:href') || '';
      if (href === ${JSON.stringify(PPLX_STOP_ICON_ID)}) return uses[i].closest('button');
    }
    return null;`),
  claude: clickExpression(`
    return document.querySelector(${JSON.stringify(CLAUDE_STOP_SELECTOR)});`),
  deepseek: clickExpression(`
    var composer = document.querySelector(${JSON.stringify(DEEPSEEK_INPUT_SELECTOR)});
    if (!composer || String(composer.value || '').trim()) return null;
    var el = composer;
    for (var i = 0; el && i < 8; i++) {
      el = el.parentElement;
      var send = el ? el.querySelector(${JSON.stringify(DEEPSEEK_SEND_SELECTOR)}) : null;
      if (send) {
        return (' ' + send.className + ' ').indexOf(${JSON.stringify(` ${DEEPSEEK_DISABLED_CLASS} `)}) === -1 ? send : null;
      }
    }
    return null;`),
};

export async function clickStopGeneration(wc: WebContents, targetUrl: string): Promise<boolean> {
  const provider = providerFromUrl(targetUrl);
  const script = STOP_GENERATION_SCRIPTS[provider];
  if (!script || wc.isDestroyed()) return false;
  try {
    return await wc.executeJavaScript(script, true) === true;
  } catch {
    return false;
  }
}
