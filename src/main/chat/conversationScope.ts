import { readKnowledgeFileScope } from '../../shared/knowledgeBase';
import type { AgentRunState } from '../../shared/types';
import { config } from '../config';

type KnowledgeScope = Pick<AgentRunState, 'knowledgeIds' | 'knowledgeOnly' | 'knowledgeFiles'>;

export function configuredKnowledgeIds(ids: readonly string[]): string[] {
  return ids.filter((id) => config.knowledgeBases.some((kb) => kb.id === id));
}

export function knowledgeStillThere(state: KnowledgeScope): KnowledgeScope | null {
  const knowledgeIds = configuredKnowledgeIds(state.knowledgeIds ?? []);
  if (state.knowledgeOnly && !knowledgeIds.length) return null;
  const knowledgeFiles = state.knowledgeFiles && readKnowledgeFileScope(state.knowledgeFiles, knowledgeIds);
  if (state.knowledgeFiles && !knowledgeFiles) return null;
  return {
    ...(state.knowledgeIds ? { knowledgeIds } : {}),
    ...(knowledgeFiles ? { knowledgeFiles } : {}),
  };
}
