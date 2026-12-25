import type { FlowIssue } from '../../../../shared/flowIssues';
import { fillTemplate } from '../../../../shared/fillTemplate';

function issueSuffix(issue: FlowIssue): string {
  if (issue.kind !== 'commandDuplicate') return issue.kind;
  return issue.wins ? 'duplicate.wins' : 'duplicate.loses';
}

export function describeFlowIssue(issue: FlowIssue, t: (k: string) => string): string {
  const list = (names: readonly string[] | undefined): string => (names ?? []).join(t('common.listSeparator'));
  return fillTemplate(t(`flow.issue.${issueSuffix(issue)}`), {
    scope: issue.scope ? t(`flow.issue.scope.${issue.scope}`) : '',
    command: issue.command ?? '',
    others: list(issue.otherNames),
    names: list(issue.varNames),
    folder: issue.folder ?? '',
  });
}
