import React, { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { fillTemplate } from '../../../../shared/fillTemplate';
import { parseImageCommand } from '../../../../shared/imageTools';
import { BUILTIN_MODEL_COMMAND } from '../../../../shared/types';
import { worksByFinger } from '../../utils/touch';
import { Menu } from '../AppMenu';
import { PromptAuthorDialog, type PromptDraftApply } from '../PromptAuthorDialog';
import { useTextMenuExtra } from '../textContextMenu/textMenuExtras';
import { insertIntoField } from '../textContextMenu/textMenuTarget';

interface DraftRange {
  start: number;
  end: number;
}

export function rewriteRange(draft: string, selectionStart: number, selectionEnd: number): DraftRange | null {
  if (parseImageCommand(draft)) return null;
  const command = /^\s*\/(\S*)/.exec(draft);
  if (command?.[1].toLowerCase() === BUILTIN_MODEL_COMMAND) return null;
  const from = command ? command[0].length : 0;
  let start = Math.max(selectionStart, from);
  let end = Math.max(selectionEnd, from);
  if (!draft.slice(start, end).trim()) {
    start = from;
    end = draft.length;
  }
  const text = draft.slice(start, end);
  if (!text.trim()) return null;
  return { start: start + text.length - text.trimStart().length, end: end - (text.length - text.trimEnd().length) };
}

interface ComposerRewriteInput {
  draft: string;
  field: React.RefObject<HTMLTextAreaElement | null>;
  shell: boolean;
  t: (key: string) => string;
}

interface ComposerRewrite {
  openWhole?: () => void;
  dialog: React.ReactNode;
}

export function useComposerRewrite({ draft, field, shell, t }: ComposerRewriteInput): ComposerRewrite {
  const [opened, setOpened] = useState<(DraftRange & { draft: string }) | null>(null);
  const label = t('settings.promptAuthor.button');

  const open = (range: DraftRange): void => setOpened({ ...range, draft });

  function close(): void {
    setOpened(null);
    if (worksByFinger()) field.current?.blur();
    else field.current?.focus();
  }

  useTextMenuExtra(field, (_insert, closeMenu) => {
    const el = field.current;
    const range = el && !shell ? rewriteRange(draft, el.selectionStart, el.selectionEnd) : null;
    return (
      <Menu.Item leftSection={<Sparkles size={13} />} disabled={!range} onClick={() => { closeMenu(); if (range) open(range); }}>
        {label}
      </Menu.Item>
    );
  });

  function apply(text: string): PromptDraftApply {
    const el = field.current;
    if (!opened || !el || el.value !== opened.draft) return 'changed';
    insertIntoField(el, opened.start, opened.end, text);
    return true;
  }

  const whole = shell ? null : rewriteRange(draft, 0, 0);
  return {
    ...(whole ? { openWhole: () => open(whole) } : {}),
    dialog: opened && (
      <PromptAuthorDialog
        kind="chatMessage"
        currentPrompt={opened.draft.slice(opened.start, opened.end)}
        t={t}
        title={fillTemplate(t('settings.promptAuthor.fieldTitle'), { action: label, field: t('a11y.f.prompt') })}
        onApply={async (text) => apply(text)}
        onClose={close}
      />
    ),
  };
}
