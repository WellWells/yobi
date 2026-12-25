import type { BotBuiltinRunResult } from '../botBuiltinCommands';
import { pageAnalyzeChoice, pageForwardForLine } from '../botChat/pageForward';
import { placeCardChoices } from '../botChat/placeCard';
import type { SocketBotOutgoing } from '../botChat/socketRuntime';
import type { BotChatEvent } from '../botChat/types';
import { answerBeforeList, videoListChoices } from '../botChat/videoList';
import { FlowUserError } from '../flow/userError';
import { t } from '../i18n';
import { isLineError } from '../line/errors';
import { formatLineReply, formatLineText, verbatimLineText } from '../line/format';
import { lineSelfChatKey, parseLineSelfChatKey } from './accountKeys';
import type { LineSelfAccountLink } from './accountWatchers';
import { isLineGroupChat } from './chats';
import { LINE_SELF_NOT_RUNNING, type LineSelfFileOptions, type LineSelfQuote } from './sender';
import { hasNumberedList, menuPick, numberedMenu, typedNumber, withReplyPrefix } from './text';

const MENU_TTL_MS = 30 * 60_000;
const NUMBERED_KEPT = 500;

interface AnsweredRequest extends Pick<BotChatEvent, 'chatId' | 'userId' | 'chatKind'> {
  lineChatId: string;
  messageId: string;
}

export function inOwnGroup(event: Pick<AnsweredRequest, 'chatKind' | 'lineChatId'>): boolean {
  return event.chatKind === 'user' && isLineGroupChat(parseLineSelfChatKey(event.lineChatId).chatId);
}

interface Place {
  row: number;
  closedAt?: number;
}

interface Asking {
  text: string;
  id?: string;
  places: Map<string, Place>;
}

interface ChatMenu extends Asking {
  chatId: string;
  lines: string[];
  at: number;
  over?: true;
}

interface RunQuestion extends Asking, Pick<AnsweredRequest, 'chatId' | 'userId' | 'lineChatId'> {
  alone: boolean;
}

export interface LineSelfRow {
  id: string;
  text: string;
  row: number;
}

export interface TypedLine {
  messageId: string;
  userId: string;
  text: string;
  row: number;
  replyToId?: string;
}

interface AimedLine {
  key: string;
  menu?: ChatMenu;
  question?: RunQuestion;
}

type PickingLine = Omit<TypedLine, 'userId'>;

function dropOldest(map: Map<string, unknown>, kept: number): void {
  if (map.size > kept) map.delete(map.keys().next().value as string);
}

function sameChat(a: string, b: string): boolean {
  return parseLineSelfChatKey(a).chatId === parseLineSelfChatKey(b).chatId;
}

function sameWords(a: string, b: string): boolean {
  const words = (text: string): string => text.replace(/\s+/gu, '');
  return words(a) === words(b);
}

function carriedBy<T extends Asking>(view: string, stored: LineSelfRow, sent: readonly T[]): T | undefined {
  const alike = (id: string | undefined): T[] => sent.filter((one) => one.id === id && sameWords(one.text, stored.text));
  const found = sent.find((one) => one.id && one.id === stored.id) ?? alike(undefined)[0] ?? alike('').at(-1);
  return found?.places.has(view) ? undefined : found;
}

function mayHaveGone(err: unknown): boolean {
  return isLineError(err) && err.code === 'SEND_UNCERTAIN';
}

interface ChatConnection {
  link: LineSelfAccountLink;
  chatId: string;
}

const SKIPPED = '[lineSelf] send skipped — not connected';

export interface LineSelfDeliveryDeps {
  where: (key: string) => ChatConnection | undefined;
  hasPendingAgentAsk: (chatId: string, userId: string) => boolean;
  pictureFile?: (url: string) => Promise<string>;
  getStrings: () => Record<string, string>;
  onLog: (message: string) => void;
}

export class LineSelfDelivery {
  private menus: ChatMenu[] = [];
  private questions: RunQuestion[] = [];
  private readonly numbered = new Map<string, 'asks' | 'lists'>();
  private readonly settled = new Map<string, AimedLine>();

  constructor(private readonly deps: LineSelfDeliveryDeps) {}

  turnedOff(): void {
    for (const menu of this.menus) menu.over = true;
    this.settled.clear();
  }

  sending(): boolean {
    return [...this.questions, ...this.recent()].some((one) => one.id === undefined);
  }

  unread(account: string): { chatId: string; id: string }[] {
    const sent: (Asking & { in: string })[] = [
      ...this.questions.map((one) => ({ ...one, in: one.lineChatId })),
      ...this.recent().map((one) => ({ ...one, in: one.chatId })),
    ];
    return sent.flatMap(({ id, places, in: key }) => {
      const { account: by, chatId } = parseLineSelfChatKey(key);
      const mayHave = by === account || isLineGroupChat(chatId);
      return id && mayHave && !places.has(lineSelfChatKey(account, chatId)) ? [{ chatId, id }] : [];
    });
  }

  belowQuestion(line: Pick<RunQuestion, 'chatId' | 'lineChatId'> & TypedLine, view = line.lineChatId): boolean {
    const question = this.questionOf(line.chatId, line.userId);
    if (!question) return true;
    const settled = this.settled.get(line.messageId);
    if (settled) return settled.question === question;
    const row = question.places.get(view)?.row;
    if (question.lineChatId !== line.lineChatId || row === undefined || row >= line.row) return false;
    if (line.replyToId && line.replyToId === question.id) return true;
    if (line.replyToId && (typedNumber(line.text) !== null || this.numbered.get(line.replyToId) === 'asks')) return false;
    const menu = this.menuAbove(view, line.row);
    return !(menu && (menu.places.get(view)?.row ?? 0) > row && menuPick(line.text, menu.lines));
  }

  private questionOf(chatId: string, userId: string): RunQuestion | undefined {
    return this.questions.find((one) => one.chatId === chatId && one.userId === userId);
  }

  private aim(view: string, line: TypedLine): AimedLine | undefined {
    const settled = this.settled.get(line.messageId);
    if (settled) return settled;
    const rowOf = (one: RunQuestion): number => one.places.get(view)?.row ?? 0;
    const [question] = this.questions
      .filter((one) => one.userId === line.userId && sameChat(one.lineChatId, view)
        && this.deps.hasPendingAgentAsk(one.chatId, one.userId)
        && this.belowQuestion({ ...line, chatId: one.chatId, lineChatId: one.lineChatId }, view))
      .sort((a, b) => rowOf(b) - rowOf(a));
    const menu = question ? undefined : this.menuFor(view, line);
    const found: AimedLine | undefined = question ? { key: question.lineChatId, question } : menu && { key: menu.chatId, menu };
    if (!found) return undefined;
    this.settled.set(line.messageId, found);
    dropOldest(this.settled, NUMBERED_KEPT);
    return found;
  }

  accountFor(view: string, keys: readonly string[], line: TypedLine): string | null {
    const key = this.aim(view, line)?.key;
    return key !== undefined && keys.includes(key) ? key : null;
  }

  private recent(): ChatMenu[] {
    this.menus = this.menus.filter((menu) => Date.now() - menu.at <= MENU_TTL_MS);
    return this.menus;
  }

  private menusOf(chatId: string): ChatMenu[] {
    return this.recent().filter((menu) => menu.chatId === chatId && !menu.over && menu.places.get(chatId)?.closedAt === undefined);
  }

  private menuAbove(view: string, row: number): ChatMenu | undefined {
    const rowOf = (menu: ChatMenu): number => menu.places.get(view)?.row ?? 0;
    return this.recent().filter((menu) => {
      const place = menu.places.get(view);
      return place !== undefined && place.row < row && row < (place.closedAt ?? Infinity);
    }).sort((a, b) => rowOf(b) - rowOf(a))[0];
  }

  private menuFor(view: string, { messageId, text, row, replyToId }: PickingLine): ChatMenu | undefined {
    const settled = this.settled.get(messageId);
    const above = (): ChatMenu | undefined => (replyToId
      ? this.recent().find((one) => one.id === replyToId && sameChat(one.chatId, view))
      : this.menuAbove(view, row));
    const menu = settled ? settled.menu : above();
    return menu && !menu.over && menuPick(text, menu.lines) ? menu : undefined;
  }

  menuLine(chatId: string, line: PickingLine): string | null {
    const menu = this.menuFor(chatId, line);
    return menu?.chatId === chatId ? menuPick(line.text, menu.lines) : null;
  }

  answers(view: string, line: TypedLine): string | undefined {
    const aimed = this.aim(view, line);
    return (aimed?.question ?? aimed?.menu)?.id || undefined;
  }

  takenBack(id: string): void {
    this.menus = this.menus.filter((menu) => menu.id !== id);
    for (const question of this.questions) if (question.id === id) question.places.clear();
    for (const [line, { menu, question }] of this.settled) if ((menu ?? question)?.id === id) this.settled.delete(line);
  }

  private keepNumbered(id: string, kind: 'asks' | 'lists'): void {
    this.numbered.set(id, kind);
    dropOldest(this.numbered, NUMBERED_KEPT);
  }

  shown(chatId: string, stored: LineSelfRow, view = chatId): void {
    if ([...this.questions, ...this.recent()].some((one) => stored.id && one.id === stored.id && one.places.has(view))) return;
    const question = carriedBy(view, stored, this.questions.filter((one) => one.lineChatId === chatId));
    if (question) {
      question.places.set(view, { row: stored.row });
      question.id ||= stored.id;
      this.keepNumbered(stored.id, 'asks');
      if (question.alone) this.closeMenu(view, stored.row);
      return;
    }
    const menu = carriedBy(view, stored, this.recent().filter((one) => one.chatId === chatId));
    if (!menu) {
      const listed = hasNumberedList(stored.text) && !this.menusOf(chatId).some((one) => sameWords(one.text, stored.text));
      if (listed) {
        this.closeMenu(view, stored.row);
        this.keepNumbered(stored.id, 'lists');
      }
      return;
    }
    this.closeMenu(view, stored.row);
    menu.places.set(view, { row: stored.row });
    menu.id ||= stored.id;
    this.keepNumbered(stored.id, 'asks');
    menu.at = Date.now();
  }

  private closeMenu(view: string, row: number): void {
    for (const menu of this.recent()) {
      const place = menu.places.get(view);
      if (place && place.row < row) place.closedAt ??= row;
    }
  }

  private async ask(event: AnsweredRequest, text: string, at: ChatConnection, signal: AbortSignal | undefined): Promise<boolean> {
    const { chatId, userId, lineChatId } = event;
    const question: RunQuestion = { chatId, userId, lineChatId, text: withReplyPrefix(text), alone: inOwnGroup(event), places: new Map() };
    this.questions = [...this.questions.filter((one) => one.chatId !== chatId || one.userId !== userId), question];
    try {
      const id = await this.send(lineChatId, text, { replyTo: event.messageId, signal }, at);
      question.id = id || question.id || '';
      return true;
    } catch (err: unknown) {
      question.id ??= '';
      return mayHaveGone(err);
    }
  }

  async pushResult(event: AnsweredRequest, result: BotBuiltinRunResult, signal?: AbortSignal): Promise<boolean> {
    const at = this.deps.where(event.lineChatId);
    if (at) return this.pushThrough(at, event, result, signal);
    this.deps.onLog(SKIPPED);
    return !(result.ok && result.awaitingAnswer);
  }

  private async pushThrough(at: ChatConnection, event: AnsweredRequest, result: BotBuiltinRunResult, signal: AbortSignal | undefined): Promise<boolean> {
    const s = this.deps.getStrings();
    const quote = { replyTo: event.messageId, signal };
    if (result.ok && result.pageForward) {
      const choice = pageAnalyzeChoice(result.pageForward, s);
      await this.sendToTarget(event.lineChatId, {
        text: pageForwardForLine(result.pageForward, s, Array.from(withReplyPrefix(numberedMenu('x', [choice.label]))).length),
        pictures: result.pageForward.images,
        buttons: [choice],
        signal,
        ...(event.messageId ? { replyTo: event.messageId } : {}),
      }, { at });
      return true;
    }
    if (result.ok && result.placeCard) {
      const covered = (await this.sendFilesTo(event.lineChatId, result.files ?? [], quote, at)) > 0;
      await this.sendToTarget(event.lineChatId, {
        text: result.text,
        buttons: placeCardChoices(result.placeCard, s),
        signal,
        ...(!covered && event.messageId ? { replyTo: event.messageId } : {}),
      }, { at });
      return true;
    }
    if (result.ok && result.videoList) {
      const before = answerBeforeList(result);
      if (before) await this.pushThrough(at, event, before, signal);
      await this.sendToTarget(event.lineChatId, {
        text: result.videoList.plain,
        buttons: videoListChoices(result.videoList),
        signal,
        ...(!before && event.messageId ? { replyTo: event.messageId } : {}),
      }, { at });
      return true;
    }
    if (result.ok && result.awaitingAnswer) {
      const words = result.verbatim ? verbatimLineText(result.text) : formatLineReply(result.text, t(s, 'bot.chat.emptyResponse'));
      return words !== null && this.ask(event, words, at, signal);
    }
    const files = result.ok ? result.files ?? [] : [];
    const documents = result.ok ? result.documents ?? [] : [];
    const leadPhotos = result.ok ? result.leadPhotos ?? [] : [];
    const leadSent = leadPhotos.length > 0 && (await this.sendFilesTo(event.lineChatId, leadPhotos, quote, at)) > 0;
    const firstQuote = leadSent ? { signal } : quote;
    const withText = !result.ok || Boolean(result.text.trim()) || files.length + documents.length === 0;
    if (withText) {
      const text = result.ok
        ? formatLineReply(result.text, t(s, 'bot.chat.emptyResponse'))
        : `${t(s, 'bot.chat.runFailed', { provider: result.providerLabel })}\n${result.text}`;
      await this.post(event.lineChatId, text, firstQuote, at);
    }
    await this.postFiles(event.lineChatId, files, withText ? { signal } : firstQuote, at);
    await this.postFiles(event.lineChatId, documents, { asFile: true, ...(withText || files.length > 0 ? { signal } : firstQuote) }, at);
    return true;
  }

  private async postFiles(chatId: string, paths: readonly string[], options: LineSelfFileOptions, at: ChatConnection): Promise<number> {
    if (paths.length === 0) return 0;
    const delivered = await this.sendFilesTo(chatId, paths, options, at);
    const missed = paths.length - delivered;
    if (missed > 0) await this.post(chatId, t(this.deps.getStrings(), 'bot.lineSelf.filesOnComputer', { count: String(missed) }), { signal: options.signal }, at);
    return delivered;
  }

  private async sendFilesTo(key: string, paths: readonly string[], options: LineSelfFileOptions, at: ChatConnection): Promise<number> {
    try {
      return await at.link.sender.sendFiles(at.chatId, paths, options);
    } catch (err: unknown) {
      if (options.signal?.aborted) throw err;
      this.deps.onLog(`[lineSelf] could not send ${paths.length} file(s) to ${key}: ${err instanceof Error ? err.message : String(err)}`);
      return 0;
    }
  }

  async sendImage(event: Pick<AnsweredRequest, 'lineChatId' | 'messageId'>, message: SocketBotOutgoing): Promise<void> {
    const at = this.deps.where(event.lineChatId);
    if (!at) throw new Error(LINE_SELF_NOT_RUNNING);
    if (message.files?.length) {
      const sent = await this.sendFilesTo(event.lineChatId, message.files, { asFile: true, imageCompression: 'original', replyTo: event.messageId }, at);
      if (!sent) throw new Error('LINE file was not delivered');
    }
    await this.sendToTarget(event.lineChatId, { ...message, files: [], replyTo: event.messageId }, { at });
  }

  async sendToTarget(target: string, message: SocketBotOutgoing, options: { unlessMenuOpen?: SocketBotOutgoing; at?: ChatConnection } = {}): Promise<void> {
    const at = options.at ?? this.deps.where(target);
    if (!at) throw new Error(LINE_SELF_NOT_RUNNING);
    const buttons = message.buttons ?? [];
    const files = message.files ?? [];
    const { photos, links } = await this.picturesAsPhotos(message.pictures ?? []);
    const policy = { imageCompression: message.imageCompression, signal: message.signal };
    const taken = (): boolean => this.menusOf(target).length > 0 || this.deps.hasPendingAgentAsk(at.link.ownMid, at.link.ownMid);
    if (options.unlessMenuOpen && buttons.length > 0 && taken()) {
      await this.sendToTarget(target, options.unlessMenuOpen, { at });
      return;
    }
    const body = formatLineText([message.text, ...links].filter(Boolean).join('\n'));
    const text = numberedMenu(body, buttons.map((button) => button.label));
    const menu: ChatMenu = { chatId: target, text: withReplyPrefix(text), lines: buttons.map((button) => button.line), at: Date.now(), places: new Map() };
    if (buttons.length > 0) this.menus.push(menu);
    const withText = Boolean(body.trim()) || buttons.length > 0 || files.length + photos.length === 0;
    const quote = message.replyTo ? { replyTo: message.replyTo } : {};
    let went = 0;
    try {
      if (photos.length > 0) went += await at.link.sender.sendFiles(at.chatId, photos, { ...quote, ...policy });
      message.signal?.throwIfAborted();
      if (withText) {
        const id = await this.send(target, text, { signal: message.signal, ...(went === 0 ? quote : {}) }, at);
        menu.id = id || menu.id || '';
        went += 1;
      }
    } catch (err: unknown) {
      if (mayHaveGone(err)) menu.id ??= '';
      else this.menus = this.menus.filter((entry) => entry !== menu);
      throw err;
    }
    const delivered = await this.postFiles(target, files, { ...(went === 0 ? quote : {}), ...policy }, at);
    if (delivered < files.length && this.deps.where(target)?.link !== at.link) throw new Error(LINE_SELF_NOT_RUNNING);
    went += delivered;
    const count = files.length + photos.length;
    if (went === 0 && count > 0) {
      throw new FlowUserError('flow.error.lineSelfFilesUnsent', { count: String(count) }, `LINE PC could not send any of the ${count} file(s), and this step has no message, so nothing was sent`);
    }
  }

  private async picturesAsPhotos(pictures: readonly string[]): Promise<{ photos: string[]; links: string[] }> {
    const photos: string[] = [];
    const links: string[] = [];
    for (const url of pictures) {
      const file = (await this.deps.pictureFile?.(url).catch(() => '')) ?? '';
      if (file) photos.push(file);
      else links.push(url);
    }
    return { photos, links };
  }

  async post(chatId: string, text: string, quote: LineSelfQuote = {}, at = this.deps.where(chatId)): Promise<void> {
    if (at) await this.send(chatId, text, quote, at).catch(() => undefined);
    else this.deps.onLog(SKIPPED);
  }

  private async send(chatId: string, text: string, quote: LineSelfQuote, at: ChatConnection): Promise<string> {
    try {
      return await at.link.sender.send(at.chatId, withReplyPrefix(text), quote);
    } catch (err: unknown) {
      this.deps.onLog(`⚠️ [lineSelf] could not send to ${chatId}:${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }
}
