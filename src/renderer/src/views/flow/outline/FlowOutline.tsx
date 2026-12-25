import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { TriangleExclamationPoint } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { GroupHeader } from '../../../components/GroupHeader';

import type { ProgressState } from '../../../components/ProgressMark';
import { useScrollEdgeFade } from '../../../hooks/useScrollEdgeFade';
import { useStepServers } from '../connectorStep';
import { deleteStepWithUndo } from '../deleteStep';
import { useAgentSkillsStore } from '../../../store/agentSkillsStore';
import { useFlowOutlineStore } from '../../../store/useFlowOutlineStore';
import { useFlowStore } from '../../../store/useFlowStore';
import { isComposingKey } from '../../../utils/imeKeys';
import { listNames } from '../../../utils/listNames';
import { scrollBehavior } from '../../../utils/motion';
import { fillTemplate } from '../../../../../shared/fillTemplate';
import { missingRequiredVariables } from '../../../../../shared/flowVariables';
import type { FlowDefinition, SkillInstance } from '../../../../../shared/types';
import { SECTION_LABEL_KEY } from '../FlowHitLine';
import { findInFlow, flowPlaces, type FindSection, type FindStop } from '../flowFind';
import { useNamedModels } from '../useNamedModels';
import { FLOW_SECTION_IDS, locateStep } from './locateStep';
import { findCursor, landOnStop, showStep, useFindMove } from './findMove';
import { FindBox } from './FindBox';
import { guardTexts } from './guardText';
import { guardBlocks, hiddenByFold, hiddenByGuards, outlineRows, searchRows, selectionAfterDelete, usedBy, type OutlineRow as Row, type RowMatch } from './outlineModel';
import { OutlineRow } from './OutlineRow';
import { MATCH_FIELD_KEY, MatchExcerpt } from './MatchExcerpt';
import { rowText, summaryContext } from './rowText';
import { stepDisplayName } from '../stepSummary';
import { useI18nStore } from '../../../store/i18nStore';
import type { StepIssue } from './stepIssues';

const NO_STOPS: readonly FindStop[] = [];
const SECTIONS: readonly FindSection[] = ['name', 'trigger', 'settings'];

let lastEditorFocus: HTMLElement | null = null;
let handledFocusRequest = 0;
export function noteEditorFocus(el: HTMLElement | null): void {
  lastEditorFocus = el;
}

function scrollToSection(id: string): void {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
}

export interface FlowOutlineProps {
  flow: FlowDefinition;
  flowId: string;
  t: (key: string) => string;
  issues: ReadonlyMap<string, StepIssue>;
  runStates: ReadonlyMap<string, ProgressState>;
  runSummary: string | null;
  triggerSummary: string;
  onPicked?: () => void;
}

export const FlowOutline: React.FC<FlowOutlineProps> = ({ flow, flowId, t, issues, runStates, runSummary, triggerSummary, onPicked }) => {
  const models = useNamedModels();
  const locale = useI18nStore((s) => s.locale);
  const { selected, folded, openGuardIds, focusSearch, select, toggleFold, toggleGuard, setSearchQuery } = useFlowOutlineStore(useShallow((s) => ({
    selected: s.selected[flow.id],
    folded: s.folded[flow.id],
    openGuardIds: s.openGuards[flow.id],
    focusSearch: s.focusSearch,
    select: s.select,
    toggleFold: s.toggleFold,
    toggleGuard: s.toggleGuard,
    setSearchQuery: s.setSearchQuery,
  })));
  const search = useFlowOutlineStore((s) => (s.search?.flowId === flowId ? s.search : null));
  const query = search?.query ?? '';
  const deferredQuery = useDeferredValue(query);
  const at = search?.at ?? null;
  const [focusId, setFocusId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const fadeClass = useScrollEdgeFade(listRef);
  const moveFind = useFindMove(flowId, t);

  useEffect(() => {
    setFocusId(null);
  }, [flowId]);

  const changeQuery = (next: string): void => setSearchQuery(flowId, next);

  useEffect(() => {
    if (focusSearch === 0 || focusSearch === handledFocusRequest) return;
    handledFocusRequest = focusSearch;
    searchRef.current?.focus();
    searchRef.current?.select();
  }, [focusSearch]);

  const rows = useMemo(() => outlineRows(flow.steps), [flow.steps]);
  const byId = useMemo(() => new Map(flow.steps.map((step) => [step.id, step])), [flow.steps]);
  const namesSkill = flow.steps.some((step) => step.type === 'llm' && step.config.useTools === 'true' && !!step.config.skill);
  const skills = useAgentSkillsStore((s) => s.skills);
  useEffect(() => {
    if (namesSkill) useAgentSkillsStore.getState().initialize();
  }, [namesSkill]);
  const servers = useStepServers(flow.steps);
  const ctx = useMemo(() => summaryContext(flow, t, models, locale, skills, servers), [flow, t, models, locale, skills, servers]);
  const texts = useMemo(() => new Map(rows.map((row) => [row.step.id, rowText(row, ctx)])), [rows, ctx]);
  const foldedSet = useMemo(() => new Set(folded ?? []), [folded]);

  const usedByText = useMemo(() => {
    const texts = new Map<string, string>();
    usedBy(flow.steps).forEach((numbers, id) => texts.set(id, fillTemplate(t('flow.outline.usedBy'), { steps: listNames(numbers.map((n) => `#${n}`), locale) })));
    return texts;
  }, [flow.steps, locale, t]);

  const rowIssues = useMemo(() => {
    const merged = new Map(issues);
    for (const [id, text] of texts) {
      if (merged.has(id) || !text.issue) continue;
      merged.set(id, { text: text.issue, tone: text.state === 'warning' ? 'warning' : 'error' });
    }
    return merged;
  }, [issues, texts]);

  const searching = deferredQuery.trim() !== '';
  const places = useMemo(() => (searching ? flowPlaces(flow, ctx) : null), [searching, flow, ctx]);
  const found = useMemo(() => (places ? findInFlow(places, deferredQuery) : null), [places, deferredQuery]);
  const matches = useMemo(() => {
    const byStep = new Map<string, RowMatch>();
    for (const { place, match } of found?.places ?? []) {
      if (place.target.stepId) byStep.set(place.target.stepId, match);
    }
    return byStep;
  }, [found]);
  const sectionMatches = useMemo(() => {
    const bySection = new Map<FindSection, RowMatch>();
    for (const { place, match } of found?.places ?? []) {
      if (place.target.section) bySection.set(place.target.section, match);
    }
    return bySection;
  }, [found]);
  const stops = found?.stops ?? NO_STOPS;
  const current = findCursor(stops, at, flow.steps).on;

  const guards = useMemo(() => {
    const all = guardBlocks(rows);
    for (const [id, guard] of all) {
      if (rowIssues.has(guard.action.id) || rowIssues.has(guard.endId)) all.delete(id);
    }
    return all;
  }, [rows, rowIssues]);
  const openGuards = useMemo(() => new Set(openGuardIds ?? []), [openGuardIds]);
  const guardLines = useMemo(() => guardTexts(rows, guards, flow.steps, t), [rows, guards, flow.steps, t]);
  const isFolded = (id: string): boolean => (guards.has(id) ? !openGuards.has(id) : foldedSet.has(id));
  const toggleRow = (id: string): void => {
    if (guards.has(id)) toggleGuard(flow.id, id);
    else toggleFold(flow.id, id);
  };

  const shown = useMemo(() => {
    if (searching) return searchRows(rows, matches);
    const hidden = hiddenByFold(rows, foldedSet);
    hiddenByGuards(guards, openGuards).forEach((id) => hidden.add(id));
    return rows.filter((row) => !hidden.has(row.step.id)).map((row) => ({ row, context: false }));
  }, [searching, rows, matches, foldedSet, guards, openGuards]);

  const pickable = useMemo(() => shown.filter((entry) => !entry.context).map((entry) => entry.row.step.id), [shown]);
  const tabbableId = (focusId && pickable.includes(focusId) ? focusId : undefined)
    ?? (selected && pickable.includes(selected) ? selected : undefined)
    ?? pickable[0];

  const pick = useCallback((id: string, focusCard: boolean) => {
    const row = rows.find((r) => r.step.id === id);
    if (!row) return;
    showStep(flow.id, row, { focus: focusCard });
    onPicked?.();
  }, [rows, flow.id, onPicked]);

  const goTo = (stop: FindStop, focus: boolean): void => {
    landOnStop(flow, stop, query.trim(), focus, stops);
    onPicked?.();
  };

  const move = (delta: 1 | -1): void => {
    if (moveFind(delta)) onPicked?.();
  };

  const focusRow = (id: string | undefined): void => {
    if (!id) return;
    setFocusId(id);
    listRef.current?.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(id)}"]`)?.focus();
  };

  const menuState = useRef({ rows, pick, selected, flowId: flow.id, t });
  menuState.current = { rows, pick, selected, flowId: flow.id, t };
  const onMenu = useCallback((action: 'duplicate' | 'delete' | 'owner', id: string) => {
    const { rows: now, pick: go, selected: current, flowId, t: tr } = menuState.current;
    if (action === 'owner') {
      const owner = now.find((r) => r.step.id === id)?.owner;
      if (owner) go(owner, false);
      return;
    }
    if (action === 'duplicate') {
      const copy = useFlowStore.getState().duplicateStep(flowId, id);
      if (copy) {
        select(flowId, copy);
        locateStep(copy, { mark: true });
      }
      return;
    }
    const next = current === id ? selectionAfterDelete(now, id) : current;
    if (deleteStepWithUndo(flowId, id, tr, () => select(flowId, id))) select(flowId, next);
  }, [select]);

  const onListClick = (event: React.MouseEvent): void => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-outline-more]') || target.closest('.mantine-Menu-dropdown, [data-menu-dropdown]')) return;
    const rowEl = target.closest<HTMLElement>('[data-outline-id]');
    const id = rowEl?.dataset.outlineId;
    if (!id || rowEl.dataset.context) return;
    const fold = target.closest<HTMLElement>('[data-outline-fold]');
    if (fold?.dataset.outlineFold && !searching) {
      toggleRow(id);
      return;
    }
    setFocusId(id);
    if (searching) goTo({ target: { stepId: id }, nth: 0 }, true);
    else pick(id, false);
  };

  const onListKeyDown = (event: React.KeyboardEvent): void => {
    const rowEl = (event.target as HTMLElement).closest<HTMLElement>('[data-outline-id]');
    const id = rowEl?.dataset.outlineId;
    if (!id || (event.target as HTMLElement) !== rowEl) return;
    const at = pickable.indexOf(id);
    const row = rows.find((r) => r.step.id === id);
    const foldable = row ? (row.childCount !== undefined || (row.sectionCount ?? 0) > 0) && !searching : false;
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); focusRow(pickable[Math.min(pickable.length - 1, at + 1)]); break;
      case 'ArrowUp': event.preventDefault(); focusRow(pickable[Math.max(0, at - 1)]); break;
      case 'Home': event.preventDefault(); focusRow(pickable[0]); break;
      case 'End': event.preventDefault(); focusRow(pickable[pickable.length - 1]); break;
      case 'ArrowLeft':
        event.preventDefault();
        if (foldable && !isFolded(id)) toggleRow(id);
        else focusRow(row?.ancestors[row.ancestors.length - 1]);
        break;
      case 'ArrowRight':
        event.preventDefault();
        if (foldable && isFolded(id)) toggleRow(id);
        break;
      case 'Enter':
      case ' ': {
        event.preventDefault();
        const focus = event.key === 'Enter';
        if (searching) goTo({ target: { stepId: id }, nth: 0 }, focus);
        else pick(id, focus);
        break;
      }
      case 'Escape':
        event.preventDefault();
        (lastEditorFocus?.isConnected ? lastEditorFocus : searchRef.current)?.focus();
        break;
      case 'ContextMenu':
      case 'F10':
        if (event.key === 'F10' && !event.shiftKey) return;
        event.preventDefault();
        rowEl.querySelector<HTMLElement>('[data-outline-more]')?.click();
        break;
      default:
    }
  };

  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (isComposingKey(event.nativeEvent)) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      move(event.shiftKey ? -1 : 1);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusRow(pickable[0]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (query) changeQuery('');
      else lastEditorFocus?.focus();
    }
  };

  const issueIds = useMemo(() => rows.filter((row) => rowIssues.has(row.step.id)).map((row) => row.step.id), [rows, rowIssues]);
  const nextIssue = (): void => {
    if (issueIds.length === 0) return;
    const selIndex = rows.findIndex((row) => row.step.id === selected);
    const next = issueIds.find((id) => rows.findIndex((row) => row.step.id === id) > selIndex) ?? issueIds[0];
    pick(next, false);
  };

  const variableCount = flow.variables?.length ?? 0;
  const missingSetting = missingRequiredVariables(flow).length > 0;

  return (
    <Stack gap={6} h="100%" miw={0} style={{ overflow: 'hidden' }}>
      <Box px={8} pt={8}>
        <FindBox
          inputRef={searchRef}
          value={query}
          onChange={changeQuery}
          onKeyDown={onSearchKeyDown}
          count={stops.length}
          current={current}
          noMatch={searching && stops.length === 0 ? fillTemplate(t('flow.outline.noMatch'), { query: deferredQuery.trim() }) : ''}
          onPrevious={() => move(-1)}
          onNext={() => move(1)}
          onClear={() => { changeQuery(''); searchRef.current?.focus(); }}
          t={t}
        />
      </Box>
      <Box ref={listRef} className={fadeClass} flex={1} px={4} pb={8} style={{ overflowY: 'auto', minHeight: 0 }}>
        {(!searching || sectionMatches.size > 0) && <GroupHeader variant="plain" label={t('flow.outline.flow')} />}
        <Stack gap={0} mb={6}>
          {SECTIONS.map((section) => {
            if (searching && !sectionMatches.has(section)) return null;
            const value = section === 'name' ? flow.name || t('flow.flowName.placeholder')
              : section === 'trigger' ? triggerSummary
                : variableCount ? fillTemplate(t('flow.outline.settingsCount'), { count: String(variableCount) }) : t('flow.outline.settingsNone');
            return (
              <FlowEntry
                key={section}
                label={t(SECTION_LABEL_KEY[section])}
                value={value}
                match={sectionMatches.get(section)}
                matchLabel={sectionMatches.get(section)?.field === 'description' ? t(MATCH_FIELD_KEY.description) : undefined}
                error={section === 'settings' && missingSetting}
                t={t}
                onClick={() => (searching ? goTo({ target: { section }, nth: 0 }, true) : scrollToSection(FLOW_SECTION_IDS[section]))}
              />
            );
          })}
        </Stack>
        <Group justify="space-between" wrap="nowrap" pr={4}>
          <GroupHeader variant="plain" label={fillTemplate(t('flow.outline.steps'), { count: String(flow.steps.length) })} />
          {issueIds.length > 0 && (
            <UnstyledButton onClick={nextIssue} aria-label={fillTemplate(t('flow.outline.issues'), { count: String(issueIds.length) })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <TriangleExclamationPoint size={12} color="var(--error-text)" />
              <Text fz={12} c="var(--error-text)">{fillTemplate(t('flow.outline.issues'), { count: String(issueIds.length) })}</Text>
            </UnstyledButton>
          )}
        </Group>
        {searching && stops.length === 0 ? (
          <Text fz={12} c="var(--text-muted)" px={10} py={6}>{fillTemplate(t('flow.outline.noMatch'), { query: deferredQuery.trim() })}</Text>
        ) : (
          <Box ref={undefined} role="tree" aria-label={t('flow.outline.steps.label')} onClick={onListClick} onKeyDown={onListKeyDown}>
            {shown.map(({ row, context }) => (
              <OutlineEntry
                key={row.step.id}
                row={row}
                context={context}
                text={texts.get(row.step.id) ?? { primary: '' }}
                match={matches.get(row.step.id)}
                issue={rowIssues.get(row.step.id)}
                runState={runStates.get(row.step.id)}
                selected={row.step.id === selected}
                folded={isFolded(row.step.id)}
                guardText={!searching && guards.has(row.step.id) && !openGuards.has(row.step.id) ? guardLines.get(row.step.id) : undefined}
                searching={searching}
                tabbable={row.step.id === tabbableId}
                byId={byId}
                usedByText={usedByText.get(row.step.id)}
                t={t}
                onMenu={onMenu}
              />
            ))}
          </Box>
        )}
        {runSummary && (
          <Box mt={6}>
            <FlowEntry label={t('flow.outline.results')} value={runSummary} t={t} onClick={() => scrollToSection(FLOW_SECTION_IDS.results)} />
          </Box>
        )}
      </Box>
    </Stack>
  );
};

interface FlowEntryProps {
  label: string;
  value: string;
  match?: RowMatch;
  matchLabel?: string;
  error?: boolean;
  t: (key: string) => string;
  onClick: () => void;
}

function FlowEntry({ label, value, match, matchLabel, error, t, onClick }: FlowEntryProps) {
  return (
    <UnstyledButton onClick={onClick} px={10} py={3} style={{ borderRadius: 6, display: 'block', minWidth: 0 }}>
      <Text fz={12} c="var(--text-muted)" lineClamp={1}>{label}</Text>
      <Text fz={13} lineClamp={1} c={error ? 'var(--error-text)' : undefined} style={{ wordBreak: 'break-all' }}>
        {match?.hit ? <MatchExcerpt match={match} label={matchLabel} t={t} fz={13} /> : value}
      </Text>
    </UnstyledButton>
  );
}

const RUN_LABEL_KEY: Record<ProgressState, string> = {
  done: 'flow.outline.run.done',
  failed: 'flow.outline.run.failed',
  softFailed: 'flow.outline.run.softFailed',
  active: 'flow.outline.run.active',
  skipped: 'flow.outline.run.skipped',
  pending: 'flow.outline.run.pending',
};

interface EntryProps {
  row: Row;
  context: boolean;
  text: { primary: string; secondary?: string; state?: string; issue?: string };
  match?: RowMatch;
  issue?: StepIssue;
  runState?: ProgressState;
  selected: boolean;
  folded: boolean;
  guardText?: string;
  searching: boolean;
  tabbable: boolean;
  byId: ReadonlyMap<string, SkillInstance>;
  usedByText?: string;
  t: (key: string) => string;
  onMenu: (action: 'duplicate' | 'delete' | 'owner', id: string) => void;
}

function OutlineEntry({ row, context, text, match, issue, runState, selected, folded, guardText, searching, tabbable, byId, usedByText, t, onMenu }: EntryProps) {
  const { step } = row;
  const typeName = t(`flow.skill.${step.type}`);
  const end = step.type === 'end_loop' || step.type === 'end_if';
  const foldable = !searching && (row.childCount !== undefined ? row.childCount > 0 : (row.sectionCount ?? 0) > 0);
  const tooltip = [
    typeName,
    step.outputKey && !end ? `{{${step.outputKey}}}` : '',
    text.primary,
    text.secondary ?? '',
    issue?.text ?? '',
    usedByText ?? '',
  ].filter(Boolean).join(' · ');
  const owner = row.owner ? byId.get(row.owner) : undefined;
  return (
    <OutlineRow
      id={step.id}
      index={row.index}
      type={step.type}
      color={step.color}
      depth={row.depth}
      primary={text.primary}
      secondary={end ? undefined : guardText ?? text.secondary ?? (folded && row.childCount ? fillTemplate(t('flow.outline.foldedCount'), { count: String(row.childCount) }) : undefined)}
      match={match && match.field !== 'name' && match.field !== 'summary' ? match : undefined}
      matchLabel={match ? t(MATCH_FIELD_KEY[match.field]) : undefined}
      issue={issue?.text}
      issueTone={issue?.tone}
      runState={runState}
      runLabel={runState ? t(RUN_LABEL_KEY[runState]) : undefined}
      selected={selected}
      context={context}
      end={end}
      foldable={foldable}
      folded={folded}
      tabbable={tabbable}
      typeName={typeName}
      tooltip={owner ? `${tooltip} · ${stepDisplayName(owner, t)}` : tooltip}
      levelLabel={row.depth > 3 ? `L${row.depth + 1}` : undefined}
      t={t}
      onMenu={onMenu}
      canDuplicate={!end}
      canDelete
      ownerTarget={Boolean(row.owner)}
    />
  );
}
