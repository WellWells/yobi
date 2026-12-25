import { fileApi } from '../api/electronApi';
import { showText } from '../hooks/openConversationFile';
import { isMainView, useAppStore, type MainView } from '../store/appStore';
import { useFlowStore } from '../store/useFlowStore';

const PLACE_KEY = 'yobi-web-place';

interface Place {
  view: MainView;
  conversation?: string;
  flow?: string;
  newFlow?: boolean;
}

function keep(): void {
  const { lastMainView, selectedFile } = useAppStore.getState();
  const { selectedFlowId: flow, newFlowOpen } = useFlowStore.getState();
  const place: Place = { view: lastMainView, ...(selectedFile ? { conversation: selectedFile.path } : {}), ...(flow ? { flow } : {}), ...(newFlowOpen ? { newFlow: true } : {}) };
  try {
    sessionStorage.setItem(PLACE_KEY, JSON.stringify(place));
  } catch { }
}

function kept(): Partial<Place> {
  try {
    return (JSON.parse(sessionStorage.getItem(PLACE_KEY) ?? '{}') ?? {}) as Partial<Place>;
  } catch {
    return {};
  }
}

export async function returnToPlace(fresh = false): Promise<void> {
  window.addEventListener('pagehide', keep);
  document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });

  if (fresh) return;
  const { view, conversation, flow, newFlow } = kept();
  const app = useAppStore.getState();
  if (conversation) {
    const files = await fileApi.getList().catch(() => []);
    const file = files.find(({ path }) => path === conversation);
    const content = file ? await fileApi.getContent(file.path).catch(() => null) : null;
    if (file && content !== null) {
      app.setFiles(files);
      app.selectFile(file);
      showText(file.path, content);
    }
  }
  if (flow) useFlowStore.setState({ selectedFlowId: flow });
  else if (newFlow) useFlowStore.getState().openNewFlow();
  if (view && isMainView(view)) app.setView(view);
}
