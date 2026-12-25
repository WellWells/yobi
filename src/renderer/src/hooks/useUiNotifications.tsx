import React, { useEffect } from 'react';
import { Button, Group, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { fileApi, ipcEvents, systemApi } from '../api/electronApi';
import { useAppStore } from '../store/appStore';
import { useI18nStore } from '../store/i18nStore';
import { secretFailureCategory } from '../store/secretHealthStore';
import { announce } from '../store/announcerStore';
import type { UiNotificationPayload } from '../../../shared/types';
import { fileButton } from '../utils/deviceFiles';
import { isWebClient } from '../utils/webClient';

export type NoticeLevel = NonNullable<UiNotificationPayload['level']>;

const LEVEL_COLORS: Record<NoticeLevel, string> = {
  success: 'var(--success)',
  info: 'var(--accent)',
  warning: 'var(--warning)',
  error: 'var(--error)',
};

const DISMISS_MS = 5_000;
const DISMISS_MS_ERROR = 10_000;
export const UNDO_NOTICE_MS = 6_000;

export interface AppNotice {
  title?: string;
  message?: string;
  level?: NoticeLevel;
  filePath?: string;
  action?: UiNotificationPayload['action'];
  undo?: { label: string; run: () => void };
  button?: { label: string; run: () => void };
}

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
  if (action.id === 'open-connector-settings') {
    useAppStore.getState().openSettingsCategory('connectors');
    return;
  }
  if (action.id === 'open-device-settings') {
    useAppStore.getState().openSettingsCategory('phone');
    return;
  }
  useAppStore.getState().openSettingsCategory(secretFailureCategory());
}

function noticeBody(detail: string | undefined, notice: AppNotice, getId: () => string): React.ReactNode {
  const { t } = useI18nStore.getState();
  const { filePath, action } = notice;
  const own = notice.undo ?? notice.button;
  if (own) {
    return (
      <Stack gap={8}>
        {detail ? <Text fz="var(--font-size-sm)">{detail}</Text> : null}
        <Group gap={8}>
          <Button
            variant="default"
            size="compact-xs"
            onClick={() => {
              notifications.hide(getId());
              own.run();
            }}
          >
            {own.label}
          </Button>
        </Group>
      </Stack>
    );
  }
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
            <Button variant="default" size="compact-xs" onClick={() => fileButton().run(filePath)}>
              {t(isWebClient() ? fileButton().labelKey : 'capture.toast.openFolder')}
            </Button>
            {!isWebClient() && (
              <Button size="compact-xs" onClick={() => void fileApi.openPath(filePath)}>
                {t('capture.toast.openNow')}
              </Button>
            )}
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

export function showAppNotice(notice: AppNotice): string {
  const level = notice.level ?? 'success';
  const hasActions = Boolean(notice.filePath || notice.action || notice.button);
  const hasButtons = hasActions || Boolean(notice.undo);
  const heading = notice.title ?? notice.message;
  const detail = notice.title ? notice.message : undefined;
  let id = '';
  let autoClose: number | false = level === 'error' ? DISMISS_MS_ERROR : DISMISS_MS;
  if (notice.undo) autoClose = UNDO_NOTICE_MS;
  else if (hasActions) autoClose = false;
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

export function hideAppNotices(): void {
  for (const id of windowNoticeIds) notifications.hide(id);
  windowNoticeIds.clear();
}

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
