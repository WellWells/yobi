import { BUILTIN_YOBI_SERVER_ID, bundledConnectorIds } from './builtinConnectors';
import type { ConversationDoc } from './conversationDoc';
import type { ByokProviderType, PromptPreferences } from './types';

export const PERSON_NAME_MAX = 40;
export const PEOPLE_MAX = 50;
export const PERSON_INSTRUCTIONS_MAX = 4_000;

export interface PersonPrefs {
  locale?: string;
  answerInLocale?: boolean;
  answers?: PromptPreferences;
}

export interface Person {
  id: string;
  name: string;
  models: string[];
  connectors: string[];
  createdAt: string;
  prefs?: PersonPrefs;
}

export type PersonPatch = Partial<Pick<Person, 'name' | 'models' | 'connectors'>>;

export const MEMBER_CONNECTORS: readonly string[] = [...bundledConnectorIds('chat'), ...bundledConnectorIds('web')];

export function personConnectors({ connectors }: Pick<Person, 'connectors'>): string[] {
  return [...new Set([...MEMBER_CONNECTORS, ...connectors])].filter((id) => id !== BUILTIN_YOBI_SERVER_ID);
}

export interface PersonConversation {
  id: string;
  title: string;
  provider?: string;
  at: string;
}

export interface PersonConversationDoc {
  id: string;
  doc: ConversationDoc;
}

export interface MemberRun {
  conversationId: string;
  prompt: string;
  progress?: string;
}

export interface MemberModel {
  url: string;
  label: string;
  type?: ByokProviderType;
}

export interface MemberHome {
  id: string;
  name: string;
  models: MemberModel[];
  conversations: PersonConversation[];
  run: MemberRun | null;
}

export interface MemberQuestion {
  conversationId?: string;
  text: string;
  model: string;
}

export type MemberAnswer =
  | { ok: true; conversationId: string }
  | { ok: false; message: string };

export interface PersonDirectoryEntry {
  id: string;
  name: string;
  conversations: PersonConversation[];
}
