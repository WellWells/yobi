import type { ApprovedChange } from '../../../line/approvedSend';
import { REFUSED_AS_DUPLICATE } from '../../../line/lineSendLog';
import { asRecord, failureWords, parseJsonValue } from '../toolContracts';
import type { Args, FormContext, LedgerView, ReadCaller, StandsFor } from '../toolContracts';
import { extractSendFacts, MENTION_FACT, mentionKey, mentionList, notesBefore, RECIPIENT_FACT, resolvedAccount, str, taggedIn } from './lineContractParts';

export interface Chat { id: string; name: string; type: string }

export interface Found { ok: true; chat: Chat; account: string; from: string; text: string; duplicate: boolean; tags: string[]; tagged: string[]; seen: LedgerView }
export type Checked = Found | { ok: false; code: string; why: string };

export const without = (args: Args, ...keys: string[]): Args => Object.fromEntries(Object.entries(args).filter(([key]) => !keys.includes(key)));

export function seenIn(args: Args, text: string): LedgerView {
  const facts = extractSendFacts(args, text);
  return {
    facts: (kind) => facts.filter((fact) => fact.kind === kind),
    fact: (kind, key) => facts.find((fact) => fact.kind === kind && fact.key === key),
    hasValue: () => false,
    userWords: '',
  };
}

export async function check(args: Args, read: ReadCaller, tool = 'line_send'): Promise<Checked> {
  const { text, isError } = await read(tool, { ...args, dry_run: true });
  const plan = asRecord(parseJsonValue(text));
  const to = str(plan?.to) || str(plan?.chat_id);
  if (isError || !plan || plan.error || !to) return { ok: false, code: str(plan?.error), why: failureWords(text) };
  const tags = (Array.isArray(plan.mentions) ? plan.mentions : []).map(asRecord).map((one) => `${str(one?.id)} ${str(one?.name) || str(one?.text)}`);
  return {
    ok: true,
    chat: { id: to, name: str(plan.to_name), type: str(plan.chat_type) },
    account: resolvedAccount(text) || str(args.account),
    from: str(plan.from),
    text: str(asRecord(plan.text_message)?.text) || str(plan.text),
    duplicate: notesBefore(text).some((note) => note.trim().endsWith(REFUSED_AS_DUPLICATE)),
    tags: [...new Set(tags)].sort(),
    tagged: taggedIn(plan),
    seen: seenIn(args, text),
  };
}

export function checkChat(args: Args, read: ReadCaller): Promise<Checked> {
  return check({ to: args.to, ...(str(args.account) ? { account: args.account } : {}), message: '.' }, read);
}

export async function withHeldMentions(args: Args, read: ReadCaller): Promise<{ args: Args; checked: Checked }> {
  const checked = await check(args, read);
  const people = mentionList(args);
  if (checked.ok || (people.length === 0 && args.mention_all !== true)) return { args, checked };
  const bare = without(args, 'mention', 'mention_all');
  const plain = await check(bare, read);
  if (!plain.ok) return { args, checked };
  const held: string[] = [];
  for (const one of people) if ((await check({ ...bare, mention: [one] }, read)).ok) held.push(one);
  const everyone = args.mention_all === true && (await check({ ...bare, mention_all: true }, read)).ok;
  if (held.length === 0 && !everyone) return { args: bare, checked: plain };
  const kept = { ...bare, ...(held.length > 0 ? { mention: held } : {}), ...(everyone ? { mention_all: true } : {}) };
  return { args: kept, checked: await check(kept, read) };
}

export async function foundAsShown(args: Args, ledger: LedgerView, preview: () => Promise<Checked>): Promise<Found> {
  const chat = ledger.fact(RECIPIENT_FACT, str(args.to))?.fields;
  const people = ledger.fact(MENTION_FACT, mentionKey(args))?.fields;
  const found = await preview();
  if (!found.ok) throw new Error(`LINE could not preview it: ${found.why}`);
  const sameAccount = !chat?.account || !found.account || chat.account === found.account;
  const otherChat = chat && sameAccount && chat.chat_id !== found.chat.id;
  const otherPeople = people?.chat_id === found.chat.id && people.ids !== found.tagged.join(' ');
  if (otherChat || otherPeople) {
    throw new Error('its chat or the people it tags are not the ones of the last preview any more; preview it again with dry_run');
  }
  return found;
}

const NO_TEXT = new Set(['E2EE_KEY_MISSING', 'E2EE_DISABLED', 'INVALID_ARGUMENT']);

export async function ownId(account: string, read: ReadCaller): Promise<string> {
  const { text, isError } = await read('line_get_contacts', { limit: 1, ...(account ? { account } : {}) });
  const people = parseJsonValue(text);
  const me = isError || !Array.isArray(people) ? undefined : people.map(asRecord).find((one) => one?.source === 'me');
  const id = str(me?.contact_id);
  if (!id) throw new Error(`LINE could not tell who the change is made as: ${failureWords(text)}`);
  return id;
}

export async function chatAndSender(tool: string, args: Args, { ledger, read }: FormContext): Promise<StandsFor> {
  const { chat, from, account } = await foundAsShown({ to: args.to }, ledger, async () => {
    const checked = await checkChat(args, read);
    return !checked.ok && NO_TEXT.has(checked.code) ? check(args, read, tool) : checked;
  });
  const facts: ApprovedChange = { to: chat.id, from: from || await ownId(account, read) };
  return { id: JSON.stringify(facts), facts };
}
