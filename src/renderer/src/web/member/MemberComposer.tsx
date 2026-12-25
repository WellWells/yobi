import React, { useEffect, useRef, useState } from 'react';
import { Text } from '@mantine/core';
import { AppTextarea } from '../../components/AppTextarea';
import { ComposerLayout, composerFieldRows } from '../../components/chat/ComposerLayout';
import { LinkedTextNotice } from '../../components/chat/LinkedTextNotice';
import { ModelDropdown } from '../../components/chat/ModelDropdown';
import { composerMenuDirection } from '../../components/chat/composerMenuDirection';
import { useHandheld } from '../../hooks/useHandheld';
import { useLinkedText } from '../../hooks/useLinkedText';
import { showAppNotice } from '../../hooks/useUiNotifications';
import { useI18nStore } from '../../store/i18nStore';
import { isComposingKey } from '../../utils/imeKeys';
import { keepDraft, keptDraft } from '../../utils/keptDraft';
import { isSendKey, worksByFinger } from '../../utils/touch';
import { memberApi } from './memberApi';
import { ask, pickModel, useMemberModel } from './memberStore';

interface MemberComposerProps {
  centered: boolean;
  bare: boolean;
  answering: boolean;
}

export function MemberComposer({ centered, bare, answering }: MemberComposerProps): React.ReactElement {
  const t = useI18nStore((s) => s.t);
  const handheld = useHandheld();
  const model = useMemberModel();
  const [text, setText] = useState(keptDraft);
  useEffect(() => { keepDraft(text); }, [text]);
  const linked = useLinkedText(text);
  const [sending, setSending] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const canSend = Boolean(text.trim() && model) && !answering && !sending;

  const send = async (): Promise<void> => {
    if (!canSend || !model) return;
    setSending(true);
    try {
      const refused = await ask(text, model);
      if (refused === null) setText((now) => (now === text ? '' : now));
      else showAppNotice({ message: refused, level: 'error' });
      if (worksByFinger()) field.current?.blur();
    } catch {
      showAppNotice({ message: t('web.member.failed'), level: 'error' });
    } finally {
      setSending(false);
    }
  };

  return (
    <ComposerLayout
      field={(
        <AppTextarea
          ref={field}
          tone="prompt"
          {...composerFieldRows(handheld)}
          aria-label={t('a11y.f.prompt')}
          placeholder={t(model ? 'input.placeholder.short' : 'web.member.noModels')}
          value={text}
          disabled={!model}
          onChange={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isComposingKey(event.nativeEvent) || !isSendKey(event)) return;
            event.preventDefault();
            void send();
          }}
        />
      )}
      above={linked && <LinkedTextNotice />}
      onFocusField={() => field.current?.focus()}
      model={model && (
        <ModelDropdown chip={handheld} groupNames={false} value={model} onChange={pickModel} menuDirection={composerMenuDirection(centered)} />
      )}
      note={bare && <Text ta={handheld ? 'center' : undefined} px={8} fz="var(--font-size-sm)" c="dimmed">{t('web.member.seen')}</Text>}
      canSend={canSend}
      onSend={() => { void send(); }}
      onStop={answering ? () => { void memberApi.stop(); } : undefined}
    />
  );
}
