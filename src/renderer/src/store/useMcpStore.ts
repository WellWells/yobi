import { create } from 'zustand';
import type { McpServerView } from '../../../shared/types';

interface McpState {
  servers: McpServerView[];
  loaded: boolean;
  setServers: (servers: McpServerView[]) => void;
}

export const useMcpStore = create<McpState>((set) => ({
  servers: [],
  loaded: false,
  setServers: (servers) => set({ servers, loaded: true }),
}));
