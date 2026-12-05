import { create } from 'zustand';

interface ChatNameState {
  names: ReadonlyMap<string, string>;
  remember: (chats: ReadonlyArray<{ id: string; name: string }>) => void;
}

export const useChatNameStore = create<ChatNameState>()((set) => ({
  names: new Map(),
  remember: (chats) => set((state) => {
    const changed = chats.some((chat) => chat.name && state.names.get(chat.id) !== chat.name);
    if (!changed) return state;
    const names = new Map(state.names);
    for (const chat of chats) if (chat.name) names.set(chat.id, chat.name);
    return { names };
  }),
}));
