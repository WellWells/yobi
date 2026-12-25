import type { Transporter } from 'nodemailer';
import { AnswerLostError } from '../mcp/inProcessServer';
import { mailOptions, type OutgoingMail } from './mailCompose';
import { lostAnswerText } from './mailIds';

function refused(err: unknown): boolean {
  const code = (err as { responseCode?: unknown } | null)?.responseCode;
  return typeof code === 'number' && code >= 400;
}

export async function deliverMail(transport: Transporter, mail: OutgoingMail, signal?: AbortSignal): Promise<void> {
  let handedOver = false;
  const stop = new AbortController();
  const onStop = (): void => {
    if (!handedOver) stop.abort(signal?.reason);
  };
  if (signal?.aborted) onStop();
  signal?.addEventListener('abort', onStop, { once: true });
  transport.use('stream', ({ message }, done) => {
    message.processFunc((content) => content.once('end', () => { handedOver = true; }));
    done();
  });
  try {
    await transport.sendMail({ ...mailOptions(mail), signal: stop.signal });
  } catch (err) {
    if (!handedOver || refused(err)) throw err;
    throw new AnswerLostError(lostAnswerText(mail.messageId, err instanceof Error ? err.message : String(err)), { cause: err });
  } finally {
    signal?.removeEventListener('abort', onStop);
  }
}
