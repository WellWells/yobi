import type { ApprovedChange } from '../../../line/approvedSend';
import { commandTarget } from '../../../line/nativeCommandContract';
import { asRecord, boundaryForRisk, confirmForRisk, failureWords, parseJsonValue } from '../toolContracts';
import type { ActionBoundary, Args, DescribedRow, Fact, FormContext, LedgerView, StandsFor, ToolContract, ToolRisk } from '../toolContracts';
import {
  accountKey, accountRows, digest16, ENCRYPTION_FACT, escapeText, extractSendFacts, interpretChange, isDryRun,
  recipientRow, replyRow, resolvedAccount, shownLine, shownList, str, textRow,
} from './lineContractParts';
import { chatAndSender, ownId, without } from './lineSendCheck';

type CommandTool =
  | 'line_forward' | 'line_send_sticker' | 'line_mark_read' | 'line_change_announcement'
  | 'line_create_group' | 'line_change_group' | 'line_change_friend' | 'line_share_note';

type Row = Record<string, unknown>;

const PLAN_FACT = 'line_command_plan';

function first(args: Args, ...names: string[]): string {
  return names.map((name) => str(args[name]).trim()).find(Boolean) ?? '';
}

function peopleOf(args: Args): string[] {
  const value = args.members ?? args.member ?? args.people;
  return (Array.isArray(value) ? value : [value]).map((one) => str(one).trim()).filter(Boolean);
}

function canonical(tool: CommandTool, args: Args): Args {
  if (tool === 'line_share_note') return { ...args, from: first(args, 'from', 'from_chat', 'chat'), id: first(args, 'id', 'post_id', 'note_id') };
  if (tool === 'line_change_friend') return { ...args, id: first(args, 'id', 'contact_id') };
  if (tool === 'line_create_group') return { ...args, name: first(args, 'name', 'title') };
  return { ...args, to: first(args, 'to', 'chat', 'chat_id'), id: first(args, 'id', 'message_id') };
}

const FRIEND_CHANGES = ['nickname', 'favorite', 'hidden'] as const;

function friendChange(args: Args): (typeof FRIEND_CHANGES)[number] | undefined {
  return FRIEND_CHANGES.find((name) => args[name] !== undefined && args[name] !== null);
}

function targetKey(tool: CommandTool, args: Args): string {
  const people = (): string => digest16([...peopleOf(args)].sort().join('\n'));
  switch (tool) {
    case 'line_send_sticker': return `${tool}:${str(args.to)}:${str(args.sticker).trim()}`;
    case 'line_create_group': return `${tool}:${digest16(str(args.name))}:${people()}`;
    case 'line_change_group': return `${tool}:${str(args.to)}:${str(args.action)}:${digest16(str(args.name))}:${people()}`;
    case 'line_change_announcement': return `${tool}:${str(args.to)}:${str(args.action)}:${str(args.id)}`;
    case 'line_share_note': return `${tool}:${str(args.from)}:${str(args.id)}:${str(args.to)}`;
    case 'line_change_friend': {
      const change = friendChange(args);
      return `${tool}:${str(args.id)}:${change ?? ''}:${digest16(JSON.stringify(change ? args[change] : null))}`;
    }
    default: return `${tool}:${str(args.to)}:${str(args.id)}`;
  }
}

function members(plan: Row): Row[] {
  return (Array.isArray(plan.members) ? plan.members : []).map((one) => asRecord(one) ?? {});
}

function memberIds(plan: Row): string {
  return members(plan).map((one) => str(one.id)).filter(Boolean).sort().join(' ');
}

function planFields(plan: Row): Record<string, string> {
  const message = asRecord(plan.message);
  const words = message ? `${str(message.sender)}: ${str(message.content) || str(message.type)}` : '';
  return {
    from_chat: str(plan.from_chat_name) || str(plan.from_name) || str(plan.from_chat),
    message: words,
    text: str(plan.text),
    author: str(plan.author) || str(plan.created_by),
    package: str(plan.package),
    people: shownList(members(plan).map((one) => str(one.name) || str(one.id)).filter(Boolean)),
    ids: memberIds(plan),
    name: str(plan.name),
    current: str(plan.current),
  };
}

function extractFacts(tool: CommandTool, args: Args, text: string): Fact[] {
  const plan = asRecord(parseJsonValue(text));
  if (!plan) return [];
  const facts = extractSendFacts(args, text).filter((fact) => fact.kind !== ENCRYPTION_FACT);
  const fields = planFields(plan);
  const one = (key: string): Fact => ({ kind: PLAN_FACT, key, fields, source: 'tool' });
  const shown = tool === 'line_mark_read' ? str(plan.message_id) : '';
  return [...facts, one(targetKey(tool, args)), ...(shown && shown !== str(args.id) ? [one(targetKey(tool, { ...args, id: shown }))] : [])];
}

function actionRow(tool: CommandTool, args: Args): DescribedRow {
  switch (tool) {
    case 'line_forward': return { key: 'action', value: 'forward a LINE message', valueKey: 'agent.mcp.confirm.action.forwardLine' };
    case 'line_send_sticker': return { key: 'action', value: 'send a LINE sticker', valueKey: 'agent.mcp.confirm.action.sendStickerLine' };
    case 'line_mark_read': return { key: 'action', value: 'mark a LINE chat as read', valueKey: 'agent.mcp.confirm.action.markReadLine' };
    case 'line_change_announcement':
      return str(args.action) === 'remove'
        ? { key: 'action', value: 'take down a LINE announcement', valueKey: 'agent.mcp.confirm.action.removeAnnouncementLine' }
        : { key: 'action', value: 'announce a LINE message', valueKey: 'agent.mcp.confirm.action.addAnnouncementLine' };
    case 'line_create_group': return { key: 'action', value: 'create a LINE group and invite people', valueKey: 'agent.mcp.confirm.action.createGroupLine' };
    case 'line_change_group':
      if (str(args.action) === 'rename') return { key: 'action', value: 'rename a LINE group', valueKey: 'agent.mcp.confirm.action.renameGroupLine' };
      if (str(args.action) === 'invite') return { key: 'action', value: 'invite people to a LINE group', valueKey: 'agent.mcp.confirm.action.inviteLine' };
      return { key: 'action', value: 'cancel LINE group invitations', valueKey: 'agent.mcp.confirm.action.cancelInviteLine' };
    case 'line_share_note': return { key: 'action', value: 'share a LINE note to another chat', valueKey: 'agent.mcp.confirm.action.shareNoteLine' };
    default: return friendRow(args);
  }
}

function friendRow(args: Args): DescribedRow {
  switch (friendChange(args)) {
    case 'nickname':
      return str(args.nickname).trim()
        ? { key: 'action', value: 'set the nickname of a LINE friend', valueKey: 'agent.mcp.confirm.action.nicknameLine' }
        : { key: 'action', value: 'clear the nickname of a LINE friend', valueKey: 'agent.mcp.confirm.action.clearNicknameLine' };
    case 'favorite':
      return args.favorite === true
        ? { key: 'action', value: 'make a LINE friend a favorite', valueKey: 'agent.mcp.confirm.action.favoriteLine' }
        : { key: 'action', value: 'remove a LINE friend from the favorites', valueKey: 'agent.mcp.confirm.action.unfavoriteLine' };
    case 'hidden':
      return args.hidden === true
        ? { key: 'action', value: 'hide a LINE friend', valueKey: 'agent.mcp.confirm.action.hideFriendLine' }
        : { key: 'action', value: 'show a hidden LINE friend again', valueKey: 'agent.mcp.confirm.action.showFriendLine' };
    default: return { key: 'action', value: 'change a LINE friend', valueKey: 'agent.tool.line.changeFriend' };
  }
}

function peopleRow(args: Args, known: Record<string, string> | undefined): DescribedRow {
  return { key: 'people', value: known?.people || shownList(peopleOf(args)) };
}

function sourceRow(chat: string): DescribedRow[] {
  return chat ? [{ key: 'source', value: shownLine(chat) }] : [];
}

function contentRows(tool: CommandTool, args: Args, ledger: LedgerView): DescribedRow[] {
  const known = ledger.fact(PLAN_FACT, targetKey(tool, args))?.fields;
  const message: DescribedRow = { key: 'content', value: known?.message ? shownLine(known.message) : escapeText(str(args.id)) };
  switch (tool) {
    case 'line_forward': return [...sourceRow(known?.from_chat ?? ''), message];
    case 'line_send_sticker': {
      const pack = known?.package ? `${known.package} (${str(args.sticker).trim()})` : str(args.sticker).trim();
      return [...(str(args.reply_to) ? [replyRow(str(args.reply_to), ledger)] : []), { key: 'content', value: shownLine(pack) }];
    }
    case 'line_mark_read': return [message];
    case 'line_change_announcement':
      if (known?.text) return [textRow('content', known.author ? `${known.author}: ${known.text}` : known.text)];
      return [message];
    case 'line_create_group': return [textRow('content', str(args.name)), peopleRow(args, known)];
    case 'line_change_group': return str(args.action) === 'rename' ? [textRow('content', str(args.name))] : [peopleRow(args, known)];
    case 'line_change_friend': {
      const nickname = str(args.nickname).trim();
      return [
        { key: 'people', value: escapeText(known?.name || str(args.id)) },
        ...(friendChange(args) === 'nickname' && known?.current ? [textRow('previous', known.current)] : []),
        ...(nickname ? [textRow('content', nickname)] : []),
      ];
    }
    default:
      return [...sourceRow(known?.from_chat || str(args.from)), known?.text ? textRow('content', known.author ? `${known.author}: ${known.text}` : known.text) : message];
  }
}

function realRisk(tool: CommandTool): ToolRisk {
  return tool === 'line_change_friend' ? 'mutating' : 'external';
}

function boundary(tool: CommandTool, args: Args): ActionBoundary | null {
  const action = str(args.action);
  const quiet = tool === 'line_mark_read' || (tool === 'line_change_announcement' && action === 'remove')
    || (tool === 'line_change_group' && (action === 'rename' || action === 'cancel_invite'));
  return quiet || isDryRun(args) ? null : boundaryForRisk(realRisk(tool));
}

async function standsFor(tool: CommandTool, args: Args, context: FormContext): Promise<StandsFor> {
  const shown = context.ledger.fact(PLAN_FACT, targetKey(tool, args))?.fields.ids;
  const chat = str(args.to) ? await chatAndSender(tool, args, context) : null;
  if (chat && peopleOf(args).length === 0) return chat;
  const { text, isError } = await context.read(tool, { ...without(args, 'confirm'), dry_run: true });
  const plan = asRecord(parseJsonValue(text));
  if (isError || !plan || plan.error) throw new Error(`LINE could not preview it: ${failureWords(text)}`);
  const ids = memberIds(plan);
  if (shown !== undefined && shown !== ids) throw new Error('the people it names are not the ones of the last preview any more; preview it again with dry_run');
  if (chat) return { ...chat, id: `${chat.id} ${ids}` };
  const facts: ApprovedChange = { to: commandTarget(plan), from: await ownId(resolvedAccount(text) || str(args.account), context.read) };
  return { id: JSON.stringify(facts), facts };
}

const TITLE_KEYS: Readonly<Record<CommandTool, string>> = {
  line_forward: 'agent.tool.line.forward',
  line_send_sticker: 'agent.tool.line.sendSticker',
  line_mark_read: 'agent.tool.line.markRead',
  line_change_announcement: 'agent.tool.line.changeAnnouncement',
  line_create_group: 'agent.tool.line.createGroup',
  line_change_group: 'agent.tool.line.changeGroup',
  line_change_friend: 'agent.tool.line.changeFriend',
  line_share_note: 'agent.tool.line.shareNote',
};

function commandContract(tool: CommandTool): ToolContract {
  const risk = (args: Args): ToolRisk => (isDryRun(args) ? 'read' : realRisk(tool));
  return {
    risk,
    boundary: (args) => boundary(tool, args),
    confirm: (args) => confirmForRisk(risk(args)),
    standsFor: (args, context) => standsFor(tool, canonical(tool, args), context),
    interpret: (text, isError) => interpretChange(tool, text, isError),
    targetKey: (args) => accountKey(args, targetKey(tool, canonical(tool, args))),
    extractFacts: (args, text) => (isDryRun(args) ? extractFacts(tool, canonical(tool, args), text) : []),
    describe: (raw, ledger): DescribedRow[] => {
      const args = canonical(tool, raw);
      return [actionRow(tool, args), ...accountRows(args), ...(str(args.to) ? [recipientRow(args, ledger)] : []), ...contentRows(tool, args, ledger)];
    },
    label: (raw) => {
      const args = canonical(tool, raw);
      return `${actionRow(tool, args).value}${str(args.to) ? ` in ${str(args.to)}` : ''}`;
    },
    titleKey: TITLE_KEYS[tool],
  };
}

export const LINE_COMMAND_CONTRACTS: Readonly<Record<string, ToolContract>> = Object.fromEntries(
  (Object.keys(TITLE_KEYS) as CommandTool[]).map((tool) => [tool, commandContract(tool)]),
);
