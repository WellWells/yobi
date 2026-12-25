import { knowledgeApi, mcpApi } from '../api/electronApi';
import { useKnowledgeStore } from '../store/useKnowledgeStore';
import { useMcpStore } from '../store/useMcpStore';

type Read = () => Promise<void>;

const RETRY_AFTER_MS = [1_000, 4_000, 15_000] as const;

async function readServers(): Promise<void> {
  useMcpStore.getState().setServers(await mcpApi.list());
}

async function readBases(): Promise<void> {
  const { bases, statuses } = await knowledgeApi.list();
  useKnowledgeStore.getState().setBases(bases);
  useKnowledgeStore.getState().setStatuses(statuses);
}

async function failing(reads: readonly Read[]): Promise<Read[]> {
  const done = await Promise.allSettled(reads.map((read) => read()));
  return reads.filter((_read, i) => done[i].status === 'rejected');
}

export async function loadComposerLists(): Promise<void> {
  let left = await failing([readServers, readBases]);
  for (const wait of RETRY_AFTER_MS) {
    if (left.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, wait));
    left = await failing(left);
  }
}

export async function needComposerLists(): Promise<boolean> {
  const left = await failing([
    ...(useMcpStore.getState().loaded ? [] : [readServers]),
    ...(useKnowledgeStore.getState().loaded ? [] : [readBases]),
  ]);
  return left.length === 0;
}
