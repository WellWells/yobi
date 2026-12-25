import { fillTemplate } from '../../../shared/fillTemplate';

export type ComposerNoticeKind = 'editor' | 'shell' | 'connectors' | 'flow' | 'web' | 'plain';

export interface ComposerNoticeSpec {
  kind: ComposerNoticeKind;
  messageKey: string | null;
  message: string | null;
  names: readonly string[];
  actionKey: string | null;
}

export interface ComposerNoticeInput {
  autoAttachedNames: readonly string[];
  autoFlowActive: boolean;
  autoWebActive?: boolean;
  webLabel?: string;
  plain: string | null;
  editorOpen?: boolean;
  shell?: string | null;
}

export function pickComposerNotice(input: ComposerNoticeInput): ComposerNoticeSpec | null {
  if (input.editorOpen) {
    return {
      kind: 'editor',
      messageKey: 'chat.editor.editing',
      message: null,
      names: [],
      actionKey: 'chat.editor.done',
    };
  }
  if (input.shell) {
    return { kind: 'shell', messageKey: null, message: input.shell, names: [], actionKey: null };
  }
  const autoWeb = input.autoWebActive === true;
  if (input.autoAttachedNames.length > 0) {
    return {
      kind: 'connectors',
      messageKey: 'chat.mode.connectors.auto',
      message: null,
      names: autoWeb && input.webLabel
        ? [...input.autoAttachedNames, input.webLabel]
        : input.autoAttachedNames,
      actionKey: 'chat.mode.connectors.autoRemove',
    };
  }
  if (input.autoFlowActive) {
    return {
      kind: 'flow',
      messageKey: 'chat.mode.flow.auto',
      message: null,
      names: [],
      actionKey: 'chat.mode.flow.autoUndo',
    };
  }
  if (autoWeb) {
    return {
      kind: 'web',
      messageKey: 'chat.mode.web.auto',
      message: null,
      names: [],
      actionKey: 'chat.mode.web.autoUndo',
    };
  }
  if (input.plain) {
    return { kind: 'plain', messageKey: null, message: input.plain, names: [], actionKey: null };
  }
  return null;
}

export function composerNoticeText(
  spec: ComposerNoticeSpec,
  t: (key: string) => string,
): string {
  if (spec.message !== null) return spec.message;
  if (spec.messageKey === null) return '';
  return fillTemplate(t(spec.messageKey), { names: spec.names.join(t('common.listSeparator')) });
}
