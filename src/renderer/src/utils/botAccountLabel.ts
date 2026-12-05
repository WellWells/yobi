import type { LinePairedUser, TelegramPairedUser, TelegramSettingsSnapshot } from '../../../shared/types';
import { fillTemplate } from '../../../shared/fillTemplate';

type Translate = (key: string) => string;

type TelegramNamed = Pick<TelegramPairedUser, 'userId' | 'firstName' | 'lastName' | 'username'>;

function telegramName(user: TelegramNamed): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
}

export function telegramAccountLabel(user: TelegramNamed, t: Translate): string {
  const name = telegramName(user);
  if (name) return name;
  if (user.username) return `@${user.username}`;
  return fillTemplate(t('settings.bot.account.id'), { id: String(user.userId) });
}

export function lineAccountLabel(user: LinePairedUser, t: Translate): string {
  const name = user.displayName?.trim();
  return name || fillTemplate(t('settings.bot.account.id'), { id: user.userId });
}

export function telegramAccountHandle(user: TelegramNamed): string | null {
  return telegramName(user) && user.username ? `@${user.username}` : null;
}

export function telegramAccountChoiceLabel(user: TelegramNamed, t: Translate): string {
  const label = telegramAccountLabel(user, t);
  const handle = telegramAccountHandle(user);
  return handle ? `${label} (${handle})` : label;
}

export function telegramAccountHasName(user: TelegramNamed): boolean {
  return Boolean(telegramName(user) || user.username);
}

export function namedTelegramRecipients(
  ids: string[],
  snapshot: Pick<TelegramSettingsSnapshot, 'contacts'>,
  t: Translate,
): Array<{ id: string; label: string }> {
  return ids.flatMap((id) => {
    const contact = snapshot.contacts.find((item) => item.kind === 'user' && item.id === id);
    if (!contact) return [];
    const user: TelegramNamed = {
      userId: Number(contact.id),
      firstName: contact.firstName,
      lastName: contact.lastName,
      username: contact.username,
    };
    return telegramAccountHasName(user) ? [{ id, label: telegramAccountChoiceLabel(user, t) }] : [];
  });
}
