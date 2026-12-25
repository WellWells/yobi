import * as path from 'node:path';
import { app } from 'electron';
import { stepLogForBrowsers } from '../../shared/flowAtComputer';
import type { Person } from '../../shared/people';
import { IPC } from '../../shared/types';
import type { FlowDefinition, FlowExecutionLog } from '../../shared/types';
import type { WebLook } from '../../shared/webApp';
import { restoreUnderWay } from '../backup/undoableRestore';
import { chatRunsOf } from '../chat/chatRuns';
import { config, saveConfig } from '../config';
import type { FlowManager } from '../flow';
import { sendLog, sendToRenderer, sendWebNotification, setWebBroadcast } from '../helpers';
import { getEnCache, getLangCache, loadLanguageData, t } from '../i18n';
import { getMcpRegistry } from '../mcp';
import { offeredModels } from '../people/memberModels';
import { Members } from '../people/members';
import { withPersonPrefs } from '../people/peopleConfig';
import { mediaFileOf, trashPerson } from '../people/peopleStore';
import { recordedHandler } from '../webClient/ipcRecorder';
import { stopDeviceWork } from '../webClient/deviceWork';
import { WebCalls } from '../webClient/webCall';
import { WebEvents } from '../webClient/webEvents';
import { createWebFiles } from '../webClient/webFiles';
import { createApiRun } from '../yobiApi/apiAsk';
import { createApiFlowRun } from '../yobiApi/apiFlows';
import { ApiRate } from '../yobiApi/apiRate';
import { ApiRuntime } from '../yobiApi/apiRuntime';
import { JoinNotice } from '../yobiApi/joinNotice';

const picked = new WeakMap<Record<string, string>, Record<string, string>>();

function signInWords(strings: Record<string, string>, english: Record<string, string>): Record<string, string> {
  let words = picked.get(strings);
  if (!words) {
    words = Object.fromEntries(Object.entries({ ...english, ...strings }).filter(([key]) => key.startsWith('web.')));
    picked.set(strings, words);
  }
  return words;
}

const MEMBER_WORDS: ReadonlySet<string> = new Set([IPC.GET_LANGUAGE_LIST, IPC.GET_LANGUAGE_CONTENT]);

function tellOfJoins(waiting: number): void {
  const strings = getLangCache();
  sendWebNotification(
    t(strings, 'api.join.notify.title'),
    waiting === 1 ? t(strings, 'api.join.notify.body') : t(strings, 'api.join.notify.many', { count: String(waiting) }),
    'info',
    { id: 'open-device-settings', label: t(strings, 'api.join.notify.action') },
    'yobi-join',
  );
}

const STOPS = { agent: IPC.AGENT_CANCEL, chat: IPC.CHAT_STOP_SEND, command: IPC.FLOW_STOP_CHAT_COMMAND } as const;

export function createYobiApiRuntime(deps: { getFlowManager: () => FlowManager | null }): ApiRuntime {
  const say = (key: string): string => t(getLangCache(), key);
  const flows = (): FlowDefinition[] => deps.getFlowManager()?.getAll() ?? [];
  const rate = new ApiRate();
  const events = new WebEvents();
  const joinNotice = new JoinNotice(tellOfJoins);
  const files = createWebFiles(path.join(app.getPath('temp'), 'yobi-web'));
  setWebBroadcast((channel, args) => {
    if (channel === IPC.BYOK_CHANGED) for (const { id } of config.people) members.refresh(id);
    if (channel !== IPC.FLOW_EXECUTION_LOG) return events.publish(channel, args);
    const log = args[0] as FlowExecutionLog;
    events.publish(channel, [stepLogForBrowsers(log, deps.getFlowManager()?.getAll().find(({ id }) => id === log.flowId))]);
  }, () => events.startOver());

  const savePeople = (people: Person[]): void => { saveConfig({ people }); };

  const members = new Members({
    people: () => config.people,
    models: offeredModels,
    tell: (personId, channel, args) => {
      for (const { id, person } of config.yobiApi.keys) if (person === personId) events.send(id, channel, args);
    },
    rate,
    language: () => ({ locale: config.locale, strings: getLangCache() }),
    words: loadLanguageData,
    savePrefs: (id, patch) => savePeople(withPersonPrefs(config.people, id, patch)),
    getFlowManager: deps.getFlowManager,
  });

  return new ApiRuntime({
    getConfig: () => config.yobiApi,
    save: (patch) => {
      config.yobiApi = { ...config.yobiApi, ...patch };
      saveConfig({ yobiApi: config.yobiApi });
    },
    run: createApiRun(deps),
    runFlow: createApiFlowRun({
      flows,
      keyNow: (id) => config.yobiApi.keys.find((key) => key.id === id),
      run: (flowId, runInputs, signal, may) => {
        const manager = deps.getFlowManager();
        if (!manager) return Promise.reject(new Error('Flows are not ready yet'));
        return manager.queueExecutionWithId(flowId, undefined, 'bot', undefined, signal, runInputs, async () => (may() ? null : say('web.refused.here'))).result;
      },
    }),
    mcp: { flows, connectors: getMcpRegistry },
    rate,
    say,
    onLog: sendLog,
    onChange: (snapshot) => sendToRenderer(IPC.YOBI_API_CHANGED, snapshot),
    people: {
      list: () => config.people,
      save: savePeople,
      changed: (id, less) => {
        if (less) void members.stop(id);
        members.refresh(id);
      },
      asking: (waiting) => joinNotice.asked(waiting),
      removed: (id) => {
        void members.stop(id).then(() => trashPerson(id)).catch((err: unknown) => {
          sendLog(`⚠️ [web] what a removed person asked could not be moved to the recycle bin: ${err instanceof Error ? err.message : String(err)}`);
        });
      },
    },
    web: {
      root: path.join(__dirname, '../renderer'),
      look: (): Omit<WebLook, 'password' | 'join'> => ({
        locale: config.locale,
        theme: config.theme,
        strings: signInWords(getLangCache(), getEnCache()),
        ...(app.isPackaged ? {} : { showsUntried: true }),
      }),
      events,
      files,
      memberFile: mediaFileOf,
      calls: new WebCalls({
        events, files, rate, say, log: sendLog, restoring: restoreUnderWay, flows,
        known: (keyId) => config.yobiApi.keys.some(({ id }) => id === keyId),
        member: (channel, key) => {
          const words = MEMBER_WORDS.has(channel) ? recordedHandler(channel) : undefined;
          return words ? (args) => words({ sender: { id: 0 } }, ...args) : members.call(channel, key);
        },
      }),
      stopAll: (keyId) => {
        members.stopDevice(keyId);
        stopDeviceWork(keyId);
        for (const { id, kind } of chatRunsOf(keyId)) void recordedHandler(STOPS[kind])?.({ sender: { id: 0 } }, id);
      },
    },
  });
}
