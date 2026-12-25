import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Popover, Text } from '@mantine/core';
import { Sparkles } from 'lucide-react';
import type { WritingAction } from '../../../../shared/writingTools';
import { AppTextarea } from '../AppTextarea';
import { useHandheld } from '../../hooks/useHandheld';
import { MessageMarkdown } from './MessageMarkdown';
import { RewriteResultCard } from './RewriteResultCard';
import { WritingToolsPanel } from './WritingToolsPanel';
import { WritingToolsSheet } from './WritingToolsSheet';
import { contextAround, startRewrite } from './writingToolsActions';
import { useAppStore } from '../../store/appStore';
import { usePressOutside } from '../../hooks/usePressOutside';
import { matchesShortcut } from '../../store/shortcutStore';
import { isComposingKey } from '../../utils/imeKeys';
import { useWritingToolsStore } from '../../store/writingToolsStore';
import {
  blockIndexAt, definitionsSource, splitMarkdownBlocks, type MarkdownBlock,
} from '../../utils/markdownBlocks';
import { notionEditorBlocks, selectionLocator, type SelectionLocator } from '../../utils/notionEditorBlocks';
import styles from './BlockEditor.module.css';
import { READING_TEXT_STYLE } from '../../styles/readingText';

interface Layout {
  blocks: MarkdownBlock[];
  length: number;
}

interface ActiveBlock {
  index: number;
  layout: Layout;
  caret: number;
}

interface BlockEditorProps {
  path: string;
  turnIndex: number;
  text: string;
  onChange: (text: string) => void;
  focus?: number;
  onFocusConsumed: () => void;
  t: (key: string) => string;
  notion?: boolean;
}

const EMPTY_LAYOUT: Layout = { blocks: [], length: 0 };

function measure(text: string, notion: boolean): Layout {
  return { blocks: notion ? notionEditorBlocks(text) : splitMarkdownBlocks(text), length: text.length };
}

function placeBlocks(layout: Layout, active: ActiveBlock | null, length: number): MarkdownBlock[] {
  if (!active) return layout.blocks;
  const delta = length - layout.length;
  return layout.blocks.map((block, index) => {
    if (index < active.index) return block;
    if (index === active.index) return { ...block, end: block.end + delta };
    return { ...block, start: block.start + delta, end: block.end + delta };
  });
}

function visibleLength(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function caretFromClick(content: HTMLElement, source: string, locate: SelectionLocator): number | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || !content.contains(selection.focusNode)) return null;
  const before = document.createRange();
  before.setStart(content, 0);
  before.setEnd(selection.focusNode!, selection.focusOffset);
  const shown = before.toString();
  const tail = shown.replace(/\s+/g, '').slice(-12);
  if (!tail) return 0;
  return locate(source, tail, { before: visibleLength(shown) - tail.length })?.end ?? null;
}

export const BlockEditor: React.FC<BlockEditorProps> = ({ path, turnIndex, text, onChange, focus, onFocusConsumed, t, notion = false }) => {
  const [active, setActive] = useState<ActiveBlock | null>(null);
  const [toolsFor, setToolsFor] = useState<number | null>(null);
  const handheld = useHandheld();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const job = useWritingToolsStore((s) => s.job);
  const question = useAppStore((s) => (
    s.selectedFile?.path === path ? s.conversation?.turns[turnIndex]?.prompt : undefined
  ));

  const locate = useMemo(() => selectionLocator(notion, t), [notion, t]);

  const live = useMemo(() => (active ? null : measure(text, notion)), [active, text, notion]);
  const layout = active?.layout ?? live ?? EMPTY_LAYOUT;
  const blocks = placeBlocks(layout, active, text.length);
  const definitions = definitionsSource(text, blocks);

  const openAt = useCallback((offset: number): void => {
    const current = measure(text, notion);
    const index = blockIndexAt(current.blocks, offset);
    if (index < 0 || current.blocks[index].kind === 'locked') return;
    setActive({ index, layout: current, caret: Math.max(0, offset - current.blocks[index].start) });
  }, [text, notion]);

  useEffect(() => {
    if (focus === undefined) return;
    openAt(focus);
    onFocusConsumed();
  }, [focus, openAt, onFocusConsumed]);

  useLayoutEffect(() => {
    const area = textareaRef.current;
    if (!active || !area) return;
    area.focus({ preventScroll: true });
    const caret = Math.min(active.caret, area.value.length);
    area.setSelectionRange(caret, caret);
    area.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const rootRef = useRef<HTMLDivElement>(null);
  const focusEditor = useCallback((): void => {
    rootRef.current?.closest<HTMLElement>('[tabindex="-1"]')?.focus({ preventScroll: true });
  }, []);

  usePressOutside([panelRef], (target) => {
    if (!target.closest('[data-block-tools]')) setToolsFor(null);
  }, toolsFor !== null);

  const closeTools = useCallback((): void => {
    setToolsFor(null);
    focusEditor();
  }, [focusEditor]);

  const run = useCallback((index: number, action: WritingAction, instruction?: string): void => {
    const block = blocks[index];
    if (!block) return;
    setToolsFor(null);
    setActive(null);
    focusEditor();
    void startRewrite({
      action,
      ...(instruction ? { instruction } : {}),
      text: text.slice(block.start, block.end),
      context: contextAround(text, block, question),
      target: { kind: 'draft', path, turnIndex, original: text, range: { start: block.start, end: block.end } },
    });
  }, [blocks, text, question, path, turnIndex, focusEditor]);

  const draftTarget = job?.target.kind === 'draft' && job.target.path === path && job.target.turnIndex === turnIndex
    ? job.target
    : null;
  const draftJob = draftTarget ? job : null;
  const jobBlock = draftTarget ? blockIndexAt(blocks, draftTarget.range.start) : -1;

  const hadCard = useRef(false);
  useEffect(() => {
    const hasCard = draftJob !== null;
    if (hadCard.current && !hasCard && (document.activeElement === document.body || !document.activeElement)) focusEditor();
    hadCard.current = hasCard;
  }, [draftJob, focusEditor]);

  if (blocks.length === 0) {
    return (
      <AppTextarea
        tone="body"
        autosize
        minRows={4}
        value={text}
        styles={{ input: READING_TEXT_STYLE }}
        aria-label={t('chat.edit.title')}
        placeholder={t('chat.edit.emptyHint')}
        onChange={(event) => {
          const value = event.currentTarget.value;
          const caret = event.currentTarget.selectionStart;
          onChange(value);
          const next = measure(value, notion);
          const index = blockIndexAt(next.blocks, caret);
          if (index >= 0) setActive({ index, layout: next, caret: Math.max(0, caret - next.blocks[index].start) });
        }}
      />
    );
  }

  const toolsButton = (index: number): React.ReactElement => (
    <Button
      size="compact-xs"
      variant="default"
      leftSection={<Sparkles size={12} />}
      onClick={() => setToolsFor((current) => (current === index ? null : index))}
    >
      {t('chat.selection.rewrite')}
    </Button>
  );

  return (
    <Box ref={rootRef}>
      {blocks.map((block, index) => {
        const source = text.slice(block.start, block.end);
        const card = index === jobBlock && draftJob ? <RewriteResultCard job={draftJob} t={t} /> : null;

        if (active?.index === index) {
          return (
            <React.Fragment key={`b${index}`}>
              <Box className={styles.active}>
                <AppTextarea
                  ref={textareaRef}
                  tone="body"
                  autosize
                  minRows={1}
                  value={source}
                  aria-label={t('chat.edit.block')}
                  onChange={(event) => onChange(`${text.slice(0, block.start)}${event.currentTarget.value}${text.slice(block.end)}`)}
                  onBlur={() => setActive(null)}
                  onKeyDown={(event) => {
                    if (isComposingKey(event.nativeEvent) || !matchesShortcut(event, 'answerEditor.cancel')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setActive(null);
                    focusEditor();
                  }}
                  styles={{ input: READING_TEXT_STYLE }}
                />
              </Box>
              {card}
            </React.Fragment>
          );
        }

        if (block.kind === 'locked') {
          return (
            <Box key={`b${index}`} className={styles.locked}>
              <Box className="md-content" style={{ ...READING_TEXT_STYLE, color: 'var(--text-primary)' }}>
                <MessageMarkdown notion={notion}>{source}</MessageMarkdown>
              </Box>
              <Text fz="var(--font-size-xs)" c="var(--text-muted)">{t('notion.block.lockedHint')}</Text>
            </Box>
          );
        }

        return (
          <React.Fragment key={`b${index}`}>
            <Box
              className={styles.block}
              data-rewriting={index === jobBlock || undefined}
              onClickCapture={(event) => {
                if (!event.currentTarget.contains(event.target as Node)) return;
                if ((event.target as Element).closest('a')) event.preventDefault();
              }}
              onMouseUp={(event) => {
                if (!event.currentTarget.contains(event.target as Node)) return;
                if (event.button !== 0 || (event.target as Element).closest('[data-block-tools]')) return;
                const content = event.currentTarget.querySelector<HTMLElement>('[data-block-content]');
                const caret = content ? caretFromClick(content, source, locate) : null;
                openAt(block.start + (caret ?? source.length));
              }}
            >
              <Box className={styles.tools} data-block-tools data-open={toolsFor === index || undefined}>
                {handheld ? toolsButton(index) : (
                  <Popover
                    opened={toolsFor === index}
                    onChange={(opened) => { if (!opened) setToolsFor(null); }}
                    position="bottom-end"
                    shadow="md"
                    middlewares={{ flip: true, shift: true, size: { padding: 12 } }}
                    closeOnClickOutside={false}
                    closeOnEscape={false}
                  >
                    <Popover.Target>{toolsButton(index)}</Popover.Target>
                    <Popover.Dropdown
                      p={0}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        overflow: 'hidden',
                      }}
                    >
                      <Box ref={panelRef} style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                        <WritingToolsPanel
                          onRun={(action, instruction) => run(index, action, instruction)}
                          onClose={closeTools}
                          t={t}
                        />
                      </Box>
                    </Popover.Dropdown>
                  </Popover>
                )}
              </Box>
              {block.kind === 'definition' ? (
                <Text component="div" className={styles.definition} data-block-content>{source}</Text>
              ) : (
                <Box
                  className="md-content"
                  data-block-content
                  style={{ ...READING_TEXT_STYLE, color: 'var(--text-primary)' }}
                >
                  <MessageMarkdown notion={notion}>{definitions ? `${source}\n\n${definitions}` : source}</MessageMarkdown>
                </Box>
              )}
            </Box>
            {card}
          </React.Fragment>
        );
      })}
      {handheld && (
        <WritingToolsSheet
          opened={toolsFor !== null}
          onRun={(action, instruction) => { if (toolsFor !== null) run(toolsFor, action, instruction); }}
          onClose={closeTools}
          t={t}
        />
      )}
    </Box>
  );
};
