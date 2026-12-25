import { ipcMain } from 'electron';
import type { PersonConversationDoc, PersonDirectoryEntry } from '../../shared/people';
import { IPC } from '../../shared/types';
import type { PersonSaveResult, YobiApiSnapshot } from '../../shared/yobiApi';
import { config } from '../config';
import { getOutputDir, listOutputFiles } from '../files';
import { sendToRenderer } from '../helpers';
import { copyConversation, listConversations, readConversation } from '../people/peopleStore';
import type { IpcContext } from './context';

export function registerPeopleHandlers({ yobiApiRuntime: runtime }: IpcContext): void {
  const known = (id: unknown): id is string => config.people.some((person) => person.id === id);

  ipcMain.handle(IPC.PEOPLE_SAVE, (_event, id: unknown, patch: unknown): PersonSaveResult => ({
    id: id === null || known(id) ? runtime.savePerson(id, patch) : null,
    snapshot: runtime.snapshot(),
  }));

  ipcMain.handle(IPC.PEOPLE_REMOVE, (_event, id: unknown): YobiApiSnapshot => {
    if (known(id)) runtime.removePerson(id);
    return runtime.snapshot();
  });

  ipcMain.handle(IPC.PEOPLE_DIRECTORY, (): Promise<PersonDirectoryEntry[]> =>
    Promise.all(config.people.map(async ({ id, name }) => ({ id, name, conversations: await listConversations(id) }))));

  ipcMain.handle(IPC.PEOPLE_READ, async (_event, person: unknown, conversation: unknown): Promise<PersonConversationDoc | null> =>
    (known(person) ? readConversation(person, conversation, true) : null));

  ipcMain.handle(IPC.PEOPLE_COPY, async (_event, person: unknown, conversation: unknown): Promise<string | null> => {
    const copy = known(person) ? await copyConversation(person, conversation, await getOutputDir()) : null;
    if (copy) sendToRenderer(IPC.FILE_LIST, await listOutputFiles());
    return copy;
  });
}
