import { useCallback, useEffect, useRef, useState } from 'react';
import { peopleApi, yobiApi } from '../../../api/electronApi';
import { usePageOnScreen } from '../FreezeWhileHidden';
import type { PersonPatch } from '../../../../../shared/people';
import type {
  IssuedYobiApiKey, LoginProblem, YobiApiActionResult, YobiApiServerPatch, YobiApiSnapshot, YobiConnectRequest, YobiConnectResult, YobiJoinAs,
} from '../../../../../shared/yobiApi';

const LOOK_EVERY_MS = 5_000;

export function useYobiApiSettings() {
  const [settings, setSettings] = useState<YobiApiSnapshot | null>(null);
  const [issued, setIssued] = useState<IssuedYobiApiKey | null>(null);
  const [panel, setPanel] = useState<YobiConnectResult | null>(null);
  const [panelPerson, setPanelPerson] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const panelOpen = useRef(false);
  const lastRequest = useRef<YobiConnectRequest>({});

  const onScreen = usePageOnScreen();

  const closePanel = useCallback((): void => {
    if (!panelOpen.current) return;
    panelOpen.current = false;
    setPanel(null);
    void yobiApi.endYobiPairing();
  }, []);

  useEffect(() => yobiApi.onChanged(setSettings), []);
  useEffect(() => closePanel, [closePanel]);

  useEffect(() => {
    if (onScreen) {
      const look = async (): Promise<void> => {
        const next = await yobiApi.getSettings();
        setSettings((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
      };
      void look();
      const timer = setInterval(() => { void look(); }, LOOK_EVERY_MS);
      return () => clearInterval(timer);
    }
    closePanel();
    setIssued(null);
    return undefined;
  }, [onScreen, closePanel]);

  const change = useCallback(async (action: () => Promise<YobiApiActionResult>): Promise<void> => {
    setBusy(true);
    try {
      setSettings((await action()).snapshot);
    } finally {
      setBusy(false);
    }
  }, []);

  const connect = useCallback(async (request: YobiConnectRequest): Promise<void> => {
    panelOpen.current = true;
    lastRequest.current = request;
    setBusy(true);
    try {
      const result = await yobiApi.connectYobiPhone(request);
      setSettings(result.snapshot);
      if (panelOpen.current) {
        setPanel(result);
        setPanelPerson(request.person);
      } else void yobiApi.endYobiPairing();
    } finally {
      setBusy(false);
    }
  }, []);

  return {
    settings,
    busy,
    panel: panel?.state === 'ready' && settings?.status === 'reconnecting' ? null : panel,
    panelPerson,
    connect,
    reconnect: () => connect(lastRequest.current),
    closePanel,
    issued,
    setEnabled: (enabled: boolean) => {
      closePanel();
      setIssued(null);
      return change(() => yobiApi.updateEnabled(enabled));
    },
    setServer: (patch: YobiApiServerPatch) => {
      closePanel();
      setIssued(null);
      return change(() => yobiApi.updateServer(patch));
    },
    setLogin: async (login: { name: string; password: string } | null, person?: string): Promise<LoginProblem | null> => {
      const { problem, snapshot } = await yobiApi.setYobiLogin(login, person);
      setSettings(snapshot);
      return problem ?? null;
    },
    setModel: (targetUrl: string) => change(() => yobiApi.updateModel(targetUrl)),
    createKey: async (name: string) => {
      setBusy(true);
      try {
        const made = await yobiApi.createKey(name);
        setSettings(made.snapshot);
        setIssued(made.issued);
      } finally {
        setBusy(false);
      }
    },
    dismissKey: () => setIssued(null),
    renameKey: async (id: string, name: string) => {
      setSettings(await yobiApi.renameYobiApiKey(id, name));
    },
    grantFlow: async (id: string, flowId: string, granted: boolean) => {
      setSettings(await yobiApi.grantFlow(id, flowId, granted));
    },
    removeKey: async (id: string) => {
      setIssued((current) => (current?.id === id ? null : current));
      const next = await yobiApi.removeKey(id);
      setSettings(next);
      if (settings?.paired && !next.paired) closePanel();
    },
    savePerson: async (id: string | null, patch: PersonPatch): Promise<string | null> => {
      setSettings((now) => now && { ...now, people: now.people.map((person) => (person.id === id ? { ...person, ...patch } : person)) });
      const saved = await peopleApi.save(id, patch);
      setSettings(saved.snapshot);
      return saved.id;
    },
    setJoinRequests: (joinRequests: boolean) => change(() => yobiApi.updateServer({ joinRequests })),
    allowJoin: async (id: string, as: YobiJoinAs): Promise<boolean> => {
      const { ok, snapshot } = await yobiApi.allowYobiJoin(id, as);
      setSettings(snapshot);
      return ok;
    },
    dropJoin: async (id?: string) => {
      setSettings(await yobiApi.dropYobiJoin(id));
    },
    removePerson: async (id: string) => {
      if (panelPerson === id) closePanel();
      setSettings(await peopleApi.remove(id));
    },
  };
}

export type YobiApiSettings = ReturnType<typeof useYobiApiSettings>;
