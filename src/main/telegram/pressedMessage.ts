export type PressedMessage = 'video' | 'text';

export function pressedMessageOf(ctx: { callbackQuery?: { message?: { video?: unknown; text?: string } } }): [] | [PressedMessage] {
  const message = ctx.callbackQuery?.message;
  if (message?.video) return ['video'];
  return message?.text ? ['text'] : [];
}
