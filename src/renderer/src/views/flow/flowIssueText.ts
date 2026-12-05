import type { FlowIssue } from '../../../../shared/flowIssues';
import { fillTemplate } from '../../../../shared/fillTemplate';

const JOIN = ', ';

function issueSuffix(issue: FlowIssue): string {
  if (issue.kind !== 'commandDuplicate') return issue.kind;
  return issue.wins ? 'duplicate.wins' : 'duplicate.loses';
}

export function describeFlowIssue(issue: FlowIssue, t: (k: string) => string): string {
  return fillTemplate(t(`flow.issue.${issueSuffix(issue)}`), {
    scope: issue.scope ? t(`flow.issue.scope.${issue.scope}`) : '',
    command: issue.command ?? '',
    others: (issue.otherNames ?? []).join(JOIN),
    names: (issue.varNames ?? []).join(JOIN),
    folder: issue.folder ?? '',
  });
}
