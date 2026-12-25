import { PRODUCED_FILES_KEY } from './interpolation';

export const INTERACTIVE_RUN_KEY = '__run.interactive';

export const SIGNED_IN_RUN_KEY = '__run.signedIn';

export const SIGNED_IN_SITES_RUN_KEY = '__run.signedInSites';

export const BOT_RUN_KEY = '__run.bot';

export const PUBLIC_WEB_RUN_KEY = '__run.publicWeb';

export const SCRATCH_RUN_KEY = '__run.scratch';

const SEALED_KEY_PREFIXES = ['__run.', 'bot.trigger'] as const;

export class RunContext extends Map<string, string> {
  sealed = false;

  override set(key: string, value: string): this {
    if (this.sealed && (key === PRODUCED_FILES_KEY || SEALED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix)))) return this;
    return super.set(key, value);
  }

  setProducedFiles(list: string): void {
    super.set(PRODUCED_FILES_KEY, list);
  }
}

export function outputsOf(context: ReadonlyMap<string, string>): Record<string, string> {
  const { clipboard: _clipboard, ...outputs } = Object.fromEntries(context);
  return outputs;
}

export function sealedCopy(context: Map<string, string>): RunContext {
  const copy = new RunContext(context);
  copy.sealed = true;
  return copy;
}
