import React, { useEffect } from 'react';
import { Button, Group, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { fileApi, ipcEvents, systemApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { secretFailureCategory } from '../store/secretHealthStore';
import { announce } from '../store/announcerStore';
import type { UiNotificationPayload } from '../../../shared/types';

/**
 * The app's single in-window notice surface. The other surface is the OS banner the main
 * process raises (`emitNotification`); everything shown inside the window goes through
 * `showAppNotice`.
 */

export type NoticeLevel = NonNullable<UiNotificationPayload['level']>;

// Only 'brand' is a real palette colour in this theme, so the accent is set through the
// component's own CSS variable rather than a colour name Mantine cannot resolve.
const LEVEL_COLORS: Record<NoticeLevel, string> = {
  success: 'var(--success)',
  info: 'var(--accent)',
  warning: 'var(--warning)',
  error: 'var(--error)',
};

// Long enough to read a sentence; failures get twice that. Notices with buttons never auto-close,
// except an undo: it offers a way back for a moment, then the change stands.
const DISMISS_MS = 5_000;
const DISMISS_MS_ERROR = 10_000;
export const UNDO_NOTICE_MS = 6_000;

export interface AppNotice {
  /** The bold first line. Falls back to the message when omitted. */
  title?: string;
  message?: string;
  level?: NoticeLevel;
  /** A saved file: the notice grows "show in folder" / "open" and stops auto-closing. */
  filePath?: string;
  /** Action the main process attached to an OS notice that fell back to this surface. */
  action?: UiNotificationPayload['action'];
  /** A button that takes back what the notice reports; it closes the notice. */
  undo?: { label: string; run: () => void };
}

/**
 * Ids raised from inside the window, so a caller can retract its own notices without also
 * clearing one the main process just handed over (`notifications.clean()` takes everything).
 */
const windowNoticeIds = new Set<string>();

function runPayloadAction(action: NonNullable<UiNotificationPayload['action']>): void {
  if (action.id === 'open-worker-window') {
    systemApi.showWorker();
    return;
  }
  if (action.id === 'open-site-verification') {
    if (action.site) systemApi.openSiteVerification(action.site);
    return;
  }
  if (action.id === 'open-bot-settings') {
    useAppStore.getState().openSettingsCategory('bots');
    return;
  }
  // The payload names the action, not which secret failed — the store knows that, and it is
  // the reason the notice exists at all.
  useAppStore.getState().openSettingsCategory(secretFailureCategory());
}

function noticeBody(detail: string | undefined, notice: AppNotice, getId: () => string): React.ReactNode {
  const { t } = useI18nStore.getState();
  const { filePath, action, undo } = notice;
  if (undo) {
    return (
      <Stack gap={8}>
        {detail ? <Text fz="var(--font-size-sm)">{detail}</Text> : null}
        <Group gap={8}>
          <Button
            variant="default"
            size="compact-xs"
            onClick={() => {
              notifications.hide(getId());
              undo.run();
            }}
          >
            {undo.label}
          </Button>
        </Group>
      </Stack>
    );
  }
  // What went wrong in detail is in the log: one click there from wherever the error found the
  // user. A way to look, not what the notice is about, so it does not keep the notice open.
  const logs = notice.level === 'error' ? (
    <Button
      variant="default"
      size="compact-xs"
      onClick={() => {
        notifications.hide(getId());
        useAppStore.getState().setView('logs');
      }}
    >
      {t('notify.action.viewLogs')}
    </Button>
  ) : null;
  if (!filePath && !action && !logs) return detail;

  const text = detail ? <Text fz="var(--font-size-sm)">{detail}</Text> : null;
  return (
    <Stack gap={8}>
      {text}
      <Group gap={8}>
        {filePath ? (
          <>
            <Button variant="default" size="compact-xs" onClick={() => void fileApi.showInFolder(filePath)}>
              {t('capture.toast.openFolder')}
            </Button>
            <Button size="compact-xs" onClick={() => void fileApi.openPath(filePath)}>
              {t('capture.toast.openNow')}
            </Button>
          </>
        ) : null}
        {action ? (
          <Button variant="default" size="compact-xs" onClick={() => runPayloadAction(action)}>
            {action.label}
          </Button>
        ) : null}
        {logs}
      </Group>
    </Stack>
  );
}

/** Raises a notice in the window and returns its id, so the caller can retract it. */
export function showAppNotice(notice: AppNotice): string {
  const level = notice.level ?? 'success';
  const hasActions = Boolean(notice.filePath || notice.action);
  // Buttons of the notice's own; an error's "view logs" is a way to look, not an action of it.
  const hasButtons = hasActions || Boolean(notice.undo);
  // A single-line notice reads better as the bold heading than as grey body text under an
  // empty one, so a message with no title of its own becomes the heading.
  const heading = notice.title ?? notice.message;
  const detail = notice.title ? notice.message : undefined;
  let id = '';
  let autoClose: number | false = level === 'error' ? DISMISS_MS_ERROR : DISMISS_MS;
  if (notice.undo) autoClose = UNDO_NOTICE_MS;
  else if (hasActions) autoClose = false;
  // Screen readers (WCAG 4.1.3): an error is an alert, said at once. Anything else goes through the
  // window's polite live region, which is already in the DOM — a status region inserted together
  // with its text is often missed — so the card itself is a plain group, not a second announcement.
  // A notice with buttons says so at the end, or a reader has no reason to go looking for them.
  const isError = level === 'error';
  if (!isError) {
    const actions = hasButtons ? useI18nStore.getState().t('notify.actionsAvailable') : undefined;
    announce([heading, detail, actions].filter(Boolean).join(' '));
  }
  id = notifications.show({
    role: isError ? 'alert' : 'group',
    title: heading,
    message: noticeBody(detail, notice, () => id),
    autoClose,
    withBorder: true,
    withCloseButton: true,
    style: { '--notification-color': LEVEL_COLORS[level] } as React.CSSProperties,
    onClose: () => windowNoticeIds.delete(id),
  });
  windowNoticeIds.add(id);
  return id;
}

/** Retracts every notice this window raised. Used when the context they described is gone. */
export function hideAppNotices(): void {
  for (const id of windowNoticeIds) notifications.hide(id);
  windowNoticeIds.clear();
}

/**
 * Renders, in the window, the notices the OS could not show: main sends on this channel only when
 * the native notification did not go out (no platform support, `failed` — e.g. macOS before the app
 * is allowed — or no `show` within the grace period), so a notice appears exactly once.
 */
export function useUiNotifications(): void {
  useEffect(() => ipcEvents.onUiNotification((payload: UiNotificationPayload) => {
    showAppNotice({
      title: payload.title,
      message: payload.body,
      level: payload.level ?? 'success',
      action: payload.action,
    });
  }), []);
}
