import { randomUUID } from 'node:crypto';
import { personConnectors } from '../../shared/people';
import type { MemberAnswer, MemberHome, MemberModel, MemberQuestion, MemberRun, Person, PersonPrefs } from '../../shared/people';
import { normalizePromptPreferences } from '../../shared/promptPreferences';
import { IPC } from '../../shared/types';
import type { AgentRunState, PromptPreferences } from '../../shared/types';
import type { YobiApiKey } from '../../shared/yobiApi';
import { executeAgentRun } from '../chat/agentCommand';
import { keepQuestionAtQuit } from '../chat/unansweredAtQuit';
import type { FlowManager } from '../flow';
import { abortRun, deleteRunState } from '../flow/agent/agentRunStore';
import { BOT_CHAT_TOOL_SCOPE } from '../flow/agent/agentTools';
import type { AskerLanguage } from '../askerLanguage';
import { t } from '../i18n';
import { sendLog } from '../helpers';
import type { ApiRate } from '../yobiApi/apiRate';
import {
  conversationFileOf, conversationIdOfFile, keepUnanswered, listConversations, openConversation, readConversation, renameConversation, trashConversation,
} from './peopleStore';

type Strings = Record<string, string>;

export interface MembersDeps {
  people: () => readonly Person[];
  models: () => readonly MemberModel[];
  tell: (personId: string, channel: string, args: unknown[]) => void;
  rate: ApiRate;
  language: () => AskerLanguage;
  words: (locale: string) => Promise<Strings | null>;
  savePrefs: (personId: string, patch: PersonPrefs) => void;
  getFlowManager: () => FlowManager | null;
  run?: typeof executeAgentRun;
}

const answersOf = ({ prefs }: Person): PromptPreferences => normalizePromptPreferences(prefs?.answers);

export type MemberCall = (args: readonly unknown[]) => unknown;

interface Asked {
  keyId: string;
  runId: string;
  stopped: boolean;
  shown?: MemberRun;
  done: Promise<void>;
}

export class Members {
  private readonly asked = new Map<string, Asked>();
  private readonly changes = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: MembersDeps) {}

  call(channel: string, { id: keyId, person: personId }: YobiApiKey): MemberCall | undefined {
    const person = this.deps.people().find(({ id }) => id === personId);
    if (!person) return undefined;
    switch (channel) {
      case IPC.MEMBER_HOME: return () => this.home(person);
      case IPC.MEMBER_READ: return ([id]) => readConversation(person.id, id);
      case IPC.MEMBER_ASK: return ([question]) => this.ask(person, keyId, question);
      case IPC.MEMBER_STOP: return () => { void this.stop(person.id); };
      case IPC.MEMBER_RENAME: return ([id, title]) => this.changing(person, id, () => renameConversation(person.id, id, title));
      case IPC.MEMBER_DELETE: return ([id]) => this.changing(person, id, () => trashConversation(person.id, id));
      case IPC.GET_CURRENT_LOCALE: return async () => ({ locale: (await this.languageOf(person)).locale, setByUser: true });
      case IPC.SET_CURRENT_LOCALE: return ([locale]) => this.speak(person, locale);
      case IPC.GET_PROMPT_PREFERENCES: return () => answersOf(person);
      case IPC.UPDATE_PROMPT_PREFERENCES: return ([changed]) => this.prefer(person, { answers: normalizePromptPreferences({ ...answersOf(person), ...(changed && typeof changed === 'object' ? changed : {}) }) });
      case IPC.GET_SYNC_SYSTEM_LANGUAGE_TO_MODEL: return () => person.prefs?.answerInLocale !== false;
      case IPC.UPDATE_SYNC_SYSTEM_LANGUAGE_TO_MODEL: return ([on]) => this.prefer(person, { answerInLocale: on === true });
      default: return undefined;
    }
  }

  async stop(personId: string): Promise<void> {
    const asked = this.asked.get(personId);
    if (!asked) return;
    asked.stopped = true;
    abortRun(asked.runId);
    await asked.done;
  }

  stopDevice(keyId: string): void {
    for (const [personId, asked] of this.asked) if (asked.keyId === keyId) void this.stop(personId);
  }

  refresh(personId: string): void {
    this.deps.tell(personId, IPC.MEMBER_CHANGED, []);
  }

  private readonly picks = new Map<string, object>();

  private async languageOf({ prefs }: Person): Promise<AskerLanguage> {
    const strings = prefs?.locale ? await this.deps.words(prefs.locale) : null;
    return strings ? { locale: prefs!.locale!, strings } : this.deps.language();
  }

  private async speak(person: Person, locale: unknown): Promise<boolean> {
    if (typeof locale !== 'string') return false;
    const pick = {};
    this.picks.set(person.id, pick);
    if (!await this.deps.words(locale)) return false;
    return this.picks.get(person.id) === pick ? this.prefer(person, { locale }) : true;
  }

  private prefer(person: Person, patch: PersonPrefs): true {
    this.deps.savePrefs(person.id, patch);
    return true;
  }

  private modelsOf({ models }: Person): MemberModel[] {
    return this.deps.models().filter(({ url }) => models.includes(url)).map(({ url, label, type }) => ({ url, label, ...(type ? { type } : {}) }));
  }

  private async home(person: Person): Promise<MemberHome> {
    return {
      id: person.id,
      name: person.name,
      models: this.modelsOf(person),
      conversations: await listConversations(person.id),
      run: this.asked.get(person.id)?.shown ?? null,
    };
  }

  private async changing(person: Person, id: unknown, change: () => Promise<boolean>): Promise<boolean> {
    const asked = this.asked.get(person.id);
    if (asked && (!asked.shown || asked.shown.conversationId === id)) return false;
    const going = Promise.all([this.changes.get(person.id), change()]);
    this.changes.set(person.id, going.catch(() => undefined));
    const [, changed] = await going;
    if (changed) this.refresh(person.id);
    return changed;
  }

  private async ask(person: Person, keyId: string, value: unknown): Promise<MemberAnswer> {
    const refuse = async (key: string): Promise<MemberAnswer> => ({ ok: false, message: t((await this.languageOf(person)).strings, key) });
    const { conversationId, text, model } = (value && typeof value === 'object' ? value : {}) as Partial<MemberQuestion>;
    const prompt = typeof text === 'string' ? text.trim() : '';
    if (!prompt) return refuse('api.say.empty');
    if (!this.modelsOf(person).some(({ url }) => url === model)) return refuse('web.member.modelGone');
    if (this.asked.has(person.id)) return refuse('web.member.busy');
    if (this.deps.rate.take(person.id)) return refuse('api.say.tooMany');

    let finish = (): void => undefined;
    const asked: Asked = { keyId, runId: randomUUID(), stopped: false, done: new Promise((resolve) => { finish = resolve; }) };
    this.asked.set(person.id, asked);
    const end = (): void => {
      this.asked.delete(person.id);
      finish();
      this.refresh(person.id);
    };
    try {
      await this.changes.get(person.id);
      const language = await this.languageOf(person);
      const file = conversationId === undefined
        ? await openConversation(person.id, prompt)
        : await conversationFileOf(person.id, conversationId);
      if (!file) {
        end();
        return refuse('web.member.conversationGone');
      }
      const run: MemberRun = { conversationId: conversationIdOfFile(file), prompt };
      this.show(person.id, asked, run);
      void this.answer(person, asked, file, run, model!, language).finally(end);
      return { ok: true, conversationId: run.conversationId };
    } catch (err: unknown) {
      sendLog(`⚠️ [web] ${person.name}: ${err instanceof Error ? err.message : String(err)}`);
      end();
      return refuse('web.member.failed');
    }
  }

  private show(personId: string, asked: Asked, run: MemberRun): void {
    asked.shown = run;
    this.deps.tell(personId, IPC.MEMBER_RUN, [run]);
  }

  private async answer(person: Person, asked: Asked, file: string, run: MemberRun, model: string, { locale, strings }: AskerLanguage): Promise<void> {
    const startedAt = Date.now();
    const stamp = new Date(startedAt).toISOString();
    let kept: Promise<void> | null = null;
    const keep = (reason: string): Promise<void> => {
      kept ??= keepUnanswered(file, run.prompt, reason);
      return kept;
    };
    const unanswered = (): string => t(strings, asked.stopped ? 'agent.error.cancelled' : 'web.member.failed');
    const release = keepQuestionAtQuit(() => keep(t(strings, 'chat.failed.appClosed')));
    const state: AgentRunState = {
      runId: asked.runId,
      goal: run.prompt,
      providerUrl: model,
      conversationPath: file,
      botScope: 'chat',
      status: 'running',
      turns: [],
      createdAt: stamp,
      updatedAt: stamp,
    };
    try {
      const going = (this.deps.run ?? executeAgentRun)({ flowManager: this.deps.getFlowManager() ?? undefined, getMainWin: () => null }, {
        state,
        strings,
        asker: { locale, answerInLocale: person.prefs?.answerInLocale !== false, prefs: answersOf(person) },
        origin: 'bot',
        modelNamed: true,
        modelOnly: true,
        noQuestions: true,
        toolScope: BOT_CHAT_TOOL_SCOPE,
        allowedMcpServerIds: personConnectors(person),
        memory: { surface: 'bot' },
        videoListButtons: false,
        onProgressText: (progress) => { if (!asked.stopped) this.show(person.id, asked, { ...run, progress }); },
      });
      if (asked.stopped) abortRun(asked.runId);
      const { success } = await going;
      if (!success) await keep(unanswered());
      sendLog(`[web] ${person.name}: ${success ? 'answered' : 'no answer'} after ${Math.round((Date.now() - startedAt) / 1_000)} s`);
    } catch (err: unknown) {
      sendLog(`⚠️ [web] ${person.name}: ${err instanceof Error ? err.message : String(err)}`);
      await keep(unanswered()).catch(() => undefined);
    } finally {
      release();
      await deleteRunState(asked.runId).catch(() => undefined);
    }
  }
}
