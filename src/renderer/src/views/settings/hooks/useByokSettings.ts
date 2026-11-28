import { useCallback, useEffect, useState } from 'react';
import { byokApi } from '../../../api/electronApi';
import { useAppStore } from '../../../store/appStore';
import { DEFAULT_MODEL_URL, makeByokGroupModels, makeByokModelOption } from '../../../config/models';
import {
  BYOK_DEFAULT_BASE_URLS, buildByokUrl, clampByokConcurrency, defaultByokConcurrency, resolveByokConcurrency,
} from '../../../../../shared/types';
import type { ByokConnectionProbe, ByokInstanceSnapshot, ByokProviderType, ByokSettingsSnapshot } from '../../../../../shared/types';
import { isHttpUrl } from '../../../../../shared/webUrl';

export interface ByokFormState {
  id: string | null;
  name: string;
  providerType: ByokProviderType;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** Requests in flight at once; a number input's value, so '' while the field is cleared. */
  concurrency: number | string;
}

function emptyForm(): ByokFormState {
  return {
    id: null,
    name: '',
    providerType: 'openai',
    baseUrl: BYOK_DEFAULT_BASE_URLS.openai,
    model: '',
    apiKey: '',
    concurrency: defaultByokConcurrency('openai'),
  };
}

export type ByokTestStatus = 'idle' | 'testing' | 'ok' | 'error';

/** The last "Test all" result of one saved key; kept only while the page is open. */
export interface ByokKeyTestState {
  status: Exclude<ByokTestStatus, 'idle'>;
  message: string;
}

export function useByokSettings() {
  const [snapshot, setSnapshot] = useState<ByokSettingsSnapshot | null>(null);
  const [form, setForm] = useState<ByokFormState | null>(null);
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [testStatus, setTestStatus] = useState<ByokTestStatus>('idle');
  const [testMessage, setTestMessage] = useState('');
  const [keyTests, setKeyTests] = useState<Record<string, ByokKeyTestState>>({});
  const [testingAll, setTestingAll] = useState(false);

  const syncPickerModels = useCallback((next: ByokSettingsSnapshot) => {
    const store = useAppStore.getState();
    store.setByokGroupModels(makeByokGroupModels(next.groups, next.instances));
    store.setByokModels(next.instances.map(makeByokModelOption));
  }, []);

  const applySnapshot = useCallback((next: ByokSettingsSnapshot) => {
    setSnapshot(next);
    syncPickerModels(next);
  }, [syncPickerModels]);

  const reload = useCallback(async () => {
    applySnapshot(await byokApi.getSettings());
  }, [applySnapshot]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const resetProbeState = useCallback(() => {
    setModels([]);
    setModelsError(null);
    setTestStatus('idle');
    setTestMessage('');
  }, []);

  const openAdd = useCallback(() => {
    resetProbeState();
    setForm(emptyForm());
  }, [resetProbeState]);

  const openEdit = useCallback((instance: ByokInstanceSnapshot) => {
    resetProbeState();
    setForm({
      id: instance.id,
      name: instance.name,
      providerType: instance.providerType,
      baseUrl: instance.baseUrl,
      model: instance.model,
      apiKey: '',
      concurrency: instance.concurrency,
    });
  }, [resetProbeState]);

  const closeForm = useCallback(() => {
    resetProbeState();
    setForm(null);
  }, [resetProbeState]);

  const updateForm = useCallback((patch: Partial<ByokFormState>) => {
    if (patch.baseUrl !== undefined || patch.providerType !== undefined) {
      setModels([]);
      setModelsError(null);
    }
    if (patch.baseUrl !== undefined || patch.providerType !== undefined
      || patch.apiKey !== undefined || patch.model !== undefined) {
      setTestStatus('idle');
      setTestMessage('');
    }
    setForm((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      if (patch.providerType && patch.providerType !== prev.providerType) {
        const defaults = Object.values(BYOK_DEFAULT_BASE_URLS) as string[];
        if (!prev.baseUrl.trim() || defaults.includes(prev.baseUrl.trim())) {
          next.baseUrl = BYOK_DEFAULT_BASE_URLS[patch.providerType];
        }
        // A count still at the old preset's default follows the new preset; one the user typed stays.
        if (clampByokConcurrency(prev.concurrency) === defaultByokConcurrency(prev.providerType)) {
          next.concurrency = defaultByokConcurrency(patch.providerType);
        }
      }
      return next;
    });
  }, []);

  const canProbe = form !== null
    && isHttpUrl(form.baseUrl.trim())
    && (form.apiKey.trim().length > 0 || form.id !== null);
  const canTest = canProbe && form !== null && form.model.trim().length > 0;

  const buildProbe = useCallback((): ByokConnectionProbe | null => {
    if (!form) return null;
    return {
      id: form.id ?? undefined,
      name: form.name,
      baseUrl: form.baseUrl,
      apiKey: form.apiKey,
      model: form.model,
    };
  }, [form]);

  const loadModels = useCallback(async () => {
    const probe = buildProbe();
    if (!probe) return;
    setModelsLoading(true);
    setModelsError(null);
    try {
      const result = await byokApi.listModels(probe);
      if (result.ok) {
        setModels(result.models);
        if (result.models.length === 0) setModelsError('EMPTY');
      } else {
        setModels([]);
        setModelsError(result.message ?? 'ERROR');
      }
    } finally {
      setModelsLoading(false);
    }
  }, [buildProbe]);

  const testInstance = useCallback(async () => {
    const probe = buildProbe();
    if (!probe) return;
    setTestStatus('testing');
    setTestMessage('');
    const result = await byokApi.testInstance(probe);
    if (result.ok) {
      setTestStatus('ok');
      setTestMessage(result.reply ?? '');
    } else {
      setTestStatus('error');
      setTestMessage(result.message ?? '');
    }
  }, [buildProbe]);

  const testAllKeys = useCallback(async () => {
    const ids = (snapshot?.instances ?? []).map((instance) => instance.id);
    if (ids.length === 0) return;
    setTestingAll(true);
    setKeyTests(Object.fromEntries(ids.map((id) => [id, { status: 'testing', message: '' }])));
    try {
      const results = await byokApi.testKeys(ids);
      setKeyTests(Object.fromEntries(results.map((result) => [
        result.id,
        result.ok
          ? { status: 'ok', message: result.reply ?? '' }
          : { status: 'error', message: result.message ?? '' },
      ])));
    } catch {
      setKeyTests({});
    } finally {
      setTestingAll(false);
    }
  }, [snapshot]);

  const formValid = form !== null
    && form.name.trim().length > 0
    && form.model.trim().length > 0
    && isHttpUrl(form.baseUrl.trim())
    && (form.id !== null || form.apiKey.trim().length > 0);

  const saveForm = useCallback(async () => {
    if (!form) return;
    setBusy(true);
    try {
      const result = await byokApi.saveInstance({
        id: form.id ?? undefined,
        name: form.name,
        providerType: form.providerType,
        baseUrl: form.baseUrl,
        model: form.model,
        apiKey: form.apiKey,
        concurrency: resolveByokConcurrency(form.concurrency, form.providerType),
      });
      applySnapshot(result.snapshot);
      if (result.ok) {
        // A changed key or model makes its last test result stale.
        const savedId = form.id;
        if (savedId) {
          setKeyTests((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== savedId)));
        }
        setForm(null);
      }
    } finally {
      setBusy(false);
    }
  }, [form, applySnapshot]);

  const deleteInstance = useCallback(async (id: string) => {
    setBusy(true);
    try {
      const result = await byokApi.deleteInstance(id);
      applySnapshot(result.snapshot);
      const { aiUrl, setAiUrl } = useAppStore.getState();
      if (aiUrl === buildByokUrl(id)) setAiUrl(DEFAULT_MODEL_URL);
      setForm((prev) => (prev?.id === id ? null : prev));
    } finally {
      setBusy(false);
    }
  }, [applySnapshot]);

  return {
    snapshot,
    applySnapshot,
    form,
    busy,
    formValid,
    canProbe,
    canTest,
    models,
    modelsLoading,
    modelsError,
    testStatus,
    testMessage,
    keyTests,
    testingAll,
    testAllKeys,
    reload,
    openAdd,
    openEdit,
    closeForm,
    updateForm,
    loadModels,
    testInstance,
    saveForm,
    deleteInstance,
  };
}
