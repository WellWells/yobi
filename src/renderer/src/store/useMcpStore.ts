import { create } from 'zustand';
import type { McpServerView } from '../../../shared/types';

interface McpState {
  servers: McpServerView[];
  setServers: (servers: McpServerView[]) => void;
}

export const useMcpStore = create<McpState>((set) => ({
  servers: [],
  setServers: (servers) => set({ servers }),
}));
