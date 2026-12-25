import type { OutgoingMessage, SendGate } from './approvedSend';
import { isLineError, LineError } from './errors';
import { changesAs, runCommand, type CommandHost } from './lineCommandHost';
import type { ActionPlan, ReactOptions, UnsendOptions } from './lineAction';
import { taggedIds } from './lineMention';
import type { SendFilesPlan } from './lineSendFiles';
import type { SendPlan } from './lineSendText';
import type { NativeCommandParams } from './nativeCommandContract';
import type { SendFilesRequest, SendRequest } from './lineService';

type Held = Pick<SendRequest, 'authorize' | 'signal'>;

const STOPPED = 'not sent: the request was stopped';

async function lastLook({ authorize, signal }: Held, plan: { from: string; to: string }, message: OutgoingMessage): Promise<void> {
  if (authorize) await (authorize as SendGate)(plan.from, plan.to, message);
  if (signal?.aborted) throw new LineError('SEND_FAILED', STOPPED);
}

export async function sendCommunityText(host: CommandHost, req: SendRequest): Promise<SendPlan> {
  const params: NativeCommandParams = {
    to: req.to, text: req.text,
    ...(req.replyTo ? { replyTo: req.replyTo } : {}),
    ...(req.mention?.length ? { mentions: [...req.mention] } : {}),
    ...(req.mentionAll ? { mentionAll: true } : {}),
    ...(req.allowDuplicate ? { allowDuplicate: true } : {}),
  };
  const preview = await runCommand(host, 'send', { ...params, dryRun: true });
  const plan = preview.value as SendPlan;
  if (req.dryRun) {
    preview.notes.forEach((note) => req.notify?.(note));
    return plan;
  }
  await lastLook(req, plan, { tags: taggedIds(plan.mentions ?? []) });
  const sent = await runCommand(host, 'send', { ...params, to: plan.to }, true);
  sent.notes.forEach((note) => req.notify?.(note));
  return sent.value as SendPlan;
}

export async function sendCommunityFiles(host: CommandHost, req: SendFilesRequest): Promise<SendFilesPlan> {
  const common: NativeCommandParams = {
    to: req.to,
    ...(req.asFile ? { asFile: true } : {}),
    ...(req.asVoice ? { asVoice: true } : {}),
    ...(req.allowDuplicate ? { allowDuplicate: true } : {}),
  };
  const textPart: NativeCommandParams = req.text ? { text: req.text } : {};
  const reply: NativeCommandParams = req.replyTo ? { replyTo: req.replyTo } : {};
  const preview = await runCommand(host, 'send_files', { ...common, ...textPart, ...reply, files: [...req.files], dryRun: true });
  const plan = preview.value as SendFilesPlan;
  if (req.dryRun) {
    preview.notes.forEach((note) => req.notify?.(note));
    return plan;
  }
  const repeated = plan.files.find((file, at) => plan.files.some((other, before) => before < at && other.sha256 === file.sha256));
  if (repeated && !req.allowDuplicate) throw new LineError('DUPLICATE_SEND', `${repeated.name} is in this send twice; pass allow_duplicate only if it really is to go twice`);
  const paths = [...req.files];
  for (const [at, path] of paths.entries()) await lastLook(req, plan, { tags: [], file: { path, at } });
  const out: SendFilesPlan = { ...plan, dry_run: false, sent_count: 0, files: plan.files.map((file) => ({ ...file, status: 'not_sent' })) };
  delete out.text_message;
  if (req.text) out.text_message = await sendCommunityText(host, { to: plan.to, text: req.text, dryRun: false, allowDuplicate: req.allowDuplicate, replyTo: req.replyTo, authorize: req.authorize, signal: req.signal, notify: req.notify });
  for (const [at, path] of paths.entries()) {
    try {
      await lastLook(req, plan, { tags: [], file: { path, at } });
      const sent = await runCommand(host, 'send_files', { ...common, to: plan.to, files: [path] }, true);
      sent.notes.forEach((note) => req.notify?.(note));
      out.files[at] = (sent.value as SendFilesPlan).files[0] ?? out.files[at];
      out.sent_count += 1;
    } catch (err) {
      if (out.sent_count === 0 && !out.text_message && paths.length === 1) throw err;
      const code = isLineError(err) ? err.code : 'SEND_FAILED';
      const message = err instanceof Error ? err.message : String(err);
      out.files[at] = { ...out.files[at], status: code === 'SEND_UNCERTAIN' ? 'uncertain' : 'failed', error: message };
      return { ...out, error: code, message };
    }
  }
  return out;
}

async function actOn(host: CommandHost, op: 'react' | 'unsend', params: NativeCommandParams, { dryRun, mayGo, notify }: Pick<UnsendOptions, 'dryRun' | 'mayGo' | 'notify'>): Promise<ActionPlan> {
  const shown = await runCommand(host, op, { ...params, dryRun: true });
  const preview = shown.value as ActionPlan;
  if (dryRun) {
    shown.notes.forEach((note) => notify?.(note));
    return preview;
  }
  mayGo?.(await changesAs(host, preview.to, preview.chat_type), preview.to);
  return (await runCommand(host, op, { ...params, to: preview.to }, true)).value as ActionPlan;
}

export function reactInCommunity(host: CommandHost, req: ReactOptions): Promise<ActionPlan> {
  return actOn(host, 'react', { to: req.to, id: req.id, ...(req.remove ? { remove: true } : { reaction: req.reaction ?? '' }) }, req);
}

export function unsendInCommunity(host: CommandHost, req: UnsendOptions): Promise<ActionPlan> {
  return actOn(host, 'unsend', { to: req.to, id: req.id }, req);
}
