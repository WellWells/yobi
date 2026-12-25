import { randomUUID } from 'node:crypto';
import { BUILTIN_YOBI_SERVER_ID } from '../../shared/builtinConnectors';
import { PEOPLE_MAX, PERSON_INSTRUCTIONS_MAX, PERSON_NAME_MAX } from '../../shared/people';
import type { Person, PersonPatch, PersonPrefs } from '../../shared/people';
import { isValidLocaleTag } from '../../shared/localeLanguage';
import { normalizePromptPreferences } from '../../shared/promptPreferences';

const PERSON_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function isPersonId(value: unknown): value is string {
  return typeof value === 'string' && PERSON_ID.test(value);
}

const cut = (text: string, max: number): string => text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

function personName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return cut(value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim(), PERSON_NAME_MAX);
}

function texts(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((one): one is string => typeof one === 'string').map((one) => one.trim()).filter(Boolean))];
}

const connectorIds = (value: unknown): string[] => texts(value).filter((id) => id !== BUILTIN_YOBI_SERVER_ID);

function personPrefs(value: unknown): PersonPrefs | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof PersonPrefs, unknown>>;
  const answers = raw.answers && typeof raw.answers === 'object' ? normalizePromptPreferences(raw.answers) : null;
  const prefs: PersonPrefs = {
    ...(typeof raw.locale === 'string' && isValidLocaleTag(raw.locale) ? { locale: raw.locale } : {}),
    ...(typeof raw.answerInLocale === 'boolean' ? { answerInLocale: raw.answerInLocale } : {}),
    ...(answers ? {
      answers: {
        ...answers,
        nickname: personName(answers.nickname),
        customInstructions: cut(answers.customInstructions, PERSON_INSTRUCTIONS_MAX),
      },
    } : {}),
  };
  return Object.keys(prefs).length > 0 ? prefs : null;
}

export function normalizePeople(value: unknown): Person[] {
  if (!Array.isArray(value)) return [];
  const people = new Map<string, Person>();
  for (const one of value) {
    const raw = one && typeof one === 'object' ? one as Record<string, unknown> : {};
    const name = personName(raw.name);
    if (!isPersonId(raw.id) || !name || people.has(raw.id)) continue;
    const prefs = personPrefs(raw.prefs);
    people.set(raw.id, {
      id: raw.id,
      name,
      models: texts(raw.models),
      connectors: connectorIds(raw.connectors),
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
      ...(prefs ? { prefs } : {}),
    });
  }
  return [...people.values()].slice(0, PEOPLE_MAX);
}

export function withPerson(people: readonly Person[], id: string | null, value: unknown): { people: Person[]; id: string } | null {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<keyof PersonPatch, unknown>>;
  const name = personName(raw.name);
  const patch: PersonPatch = {
    ...(name ? { name } : {}),
    ...('models' in raw ? { models: texts(raw.models) } : {}),
    ...('connectors' in raw ? { connectors: connectorIds(raw.connectors) } : {}),
  };
  if (id === null) {
    if (!name || people.length >= PEOPLE_MAX) return null;
    const person: Person = { id: randomUUID(), models: [], connectors: [], createdAt: new Date().toISOString(), ...patch, name };
    return { people: [...people, person], id: person.id };
  }
  if (!people.some((person) => person.id === id)) return null;
  return { people: people.map((person) => (person.id === id ? { ...person, ...patch } : person)), id };
}

export function withPersonPrefs(people: readonly Person[], id: string, patch: PersonPrefs): Person[] {
  return people.map((person) => {
    if (person.id !== id) return person;
    const prefs = personPrefs({ ...person.prefs, ...patch });
    return prefs ? { ...person, prefs } : person;
  });
}

export function restoredPeople(here: readonly Person[], saved: readonly Person[]): Person[] {
  const known = new Set(here.map(({ id }) => id));
  return [...here, ...saved.filter(({ id }) => !known.has(id))].slice(0, PEOPLE_MAX);
}
