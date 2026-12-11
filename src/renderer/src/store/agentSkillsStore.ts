import { create } from 'zustand';
import { skillsApi } from '../api/electronApi';
import type { AgentSkillView } from '../../../shared/agentSkills';

interface AgentSkillsState {
  skills: AgentSkillView[] | null;
  initialize: () => void;
}

let initialized = false;

export const useAgentSkillsStore = create<AgentSkillsState>((set) => ({
  skills: null,
  initialize: () => {
    if (initialized) return;
    initialized = true;
    skillsApi.onChanged((skills) => set({ skills }));
    void skillsApi.list().then((skills) => set({ skills })).catch(() => { initialized = false; });
  },
}));
