import { createContext } from 'react';

export function openKbCitationInProgram(url: string): void {
  void window.electronAPI.kbOpenCitation(url);
}

export const OpenKbCitationContext = createContext<(url: string) => void>(openKbCitationInProgram);
