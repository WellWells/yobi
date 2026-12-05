import { clipLine } from '../../../../shared/textBudget';
import { ALBUM_ID_NAMES, NOTE_ID_NAMES, timelineArg } from '../../../line/lineTimelineArgs';
import { asRecord, boundaryForRisk, confirmForRisk, embeddedError, failedResult, parseJsonValue } from '../toolContracts';
import type { Args, DescribedRow, Fact, InterpretedResult, LedgerView, ToolContract, ToolRisk } from '../toolContracts';
import {
  accountKey, accountRows, digest16, errorMessage, escapeText, extractSendFacts, interpretRows, isDryRun, recipientRow, shownLine, shownList, str,
} from './lineContractParts';

type WriteTool = 'line_add_note' | 'line_comment_note' | 'line_edit_note' | 'line_delete_note' | 'line_add_album_photos' | 'line_delete_album';

const TARGET_FACT = 'line_timeline_target';

function listOf(value: unknown): string[] {
  const list = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
  return list.filter((entry): entry is string => typeof entry === 'string' && entry !== '');
}

function photosOf(args: Args): string[] {
  return listOf(timelineArg(args, 'photo', 'photos', 'photo_ids'));
}

const ALBUM_TOOLS: ReadonlySet<string> = new Set(['line_add_album_photos', 'line_delete_album', 'line_download_album']);

function idOf(tool: string, args: Args): string {
  return str(timelineArg(args, ...(ALBUM_TOOLS.has(tool) ? ALBUM_ID_NAMES : NOTE_ID_NAMES)));
}

function commentOf(args: Args): string {
  return str(timelineArg(args, 'comment', 'comment_id'));
}

function withTo(args: Args): Args {
  return { ...args, to: str(timelineArg(args, 'to', 'chat', 'chat_id')) };
}

function targetKey(tool: WriteTool, args: Args): string {
  if (tool === 'line_edit_note') return `${tool}:${str(args.to)}:${idOf(tool, args)}:${digest16(str(args.message))}`;
  return `${tool}:${str(args.to)}:${idOf(tool, args)}:${tool === 'line_delete_album' ? photosOf(args).join(',') : commentOf(args)}`;
}

function extractFacts(tool: WriteTool, args: Args, text: string): Fact[] {
  const facts = extractSendFacts(args, text);
  const plan = asRecord(parseJsonValue(text));
  if (!plan || (tool !== 'line_delete_note' && tool !== 'line_delete_album' && tool !== 'line_edit_note')) return facts;
  const count = typeof plan.photo_count === 'number' ? String(plan.photo_count) : '';
  return [...facts, {
    kind: TARGET_FACT,
    key: targetKey(tool, args),
    fields: { text: str(plan.text), title: str(plan.title), photo_count: count, previous: str(plan.previous) },
    source: 'tool',
  }];
}

function actionRow(tool: WriteTool, args: Args): DescribedRow {
  switch (tool) {
    case 'line_add_note':
      return { key: 'action', value: 'post a note in a LINE group', valueKey: 'agent.mcp.confirm.action.addNoteLine' };
    case 'line_comment_note':
      return { key: 'action', value: 'comment on a note in a LINE group', valueKey: 'agent.mcp.confirm.action.commentNoteLine' };
    case 'line_edit_note':
      return { key: 'action', value: 'edit your LINE note', valueKey: 'agent.mcp.confirm.action.editNoteLine' };
    case 'line_delete_note':
      return commentOf(args)
        ? { key: 'action', value: 'delete your comment on a LINE note', valueKey: 'agent.mcp.confirm.action.deleteCommentLine' }
        : { key: 'action', value: 'delete your LINE note', valueKey: 'agent.mcp.confirm.action.deleteNoteLine' };
    case 'line_add_album_photos':
      return str(args.title)
        ? { key: 'action', value: 'create a LINE album', valueKey: 'agent.mcp.confirm.action.createAlbumLine' }
        : { key: 'action', value: 'add photos to a LINE album', valueKey: 'agent.mcp.confirm.action.addAlbumPhotosLine' };
    default:
      return photosOf(args).length > 0
        ? { key: 'action', value: 'delete photos from a LINE album', valueKey: 'agent.mcp.confirm.action.deletePhotosLine' }
        : { key: 'action', value: 'delete a LINE album', valueKey: 'agent.mcp.confirm.action.deleteAlbumLine' };
  }
}

function idRow(valueKey: string, id: string, key: DescribedRow['key'] = 'content'): DescribedRow {
  const shown = escapeText(id);
  return { key, value: shown, valueKey, vars: { id: shown } };
}

function contentRows(tool: WriteTool, args: Args, ledger: LedgerView): DescribedRow[] {
  if (tool === 'line_add_note' || tool === 'line_comment_note') return [{ key: 'content', value: shownLine(str(args.message)) }];
  if (tool === 'line_add_album_photos') {
    const files = listOf(args.file);
    return [
      str(args.title) ? { key: 'content', value: shownLine(str(args.title)) } : idRow('agent.mcp.confirm.lineAlbumId', idOf(tool, args)),
      ...(files.length > 0 ? [{ key: 'items' as const, value: shownList(files) }] : []),
    ];
  }
  const known = ledger.fact(TARGET_FACT, targetKey(tool, args))?.fields;
  if (tool === 'line_edit_note') {
    const previous: DescribedRow = known?.previous
      ? { key: 'previous', value: shownLine(known.previous) }
      : idRow('agent.mcp.confirm.lineNoteId', idOf(tool, args), 'previous');
    return [previous, { key: 'content', value: shownLine(str(args.message)) }];
  }
  if (tool === 'line_delete_note') {
    if (known?.text) return [{ key: 'content', value: shownLine(known.text) }];
    return [commentOf(args) ? idRow('agent.mcp.confirm.lineCommentId', commentOf(args)) : idRow('agent.mcp.confirm.lineNoteId', idOf(tool, args))];
  }
  const photos = photosOf(args);
  const count = known?.photo_count && photos.length === 0 ? ` (${known.photo_count})` : '';
  const album: DescribedRow = known?.title
    ? { key: 'content', value: shownLine(`${known.title}${count}`) }
    : idRow('agent.mcp.confirm.lineAlbumId', idOf(tool, args));
  return [album, ...(photos.length > 0 ? [{ key: 'items' as const, value: shownList(photos) }] : [])];
}

function interpretAlbumAdd(plan: Record<string, unknown>): InterpretedResult {
  const files = (Array.isArray(plan.files) ? plan.files : []).map((f) => asRecord(f) ?? {});
  const sent = files.filter((f) => f.status === 'sent').length;
  const uncertain = files.filter((f) => f.status === 'uncertain').length;
  const made = plan.action === 'album_create' && plan.sent === true;
  const error = str(plan.message) || str(plan.error);
  if (!error) return { outcome: 'succeeded', summary: `${made ? 'created the album and ' : ''}added ${sent} photos; never add them again` };
  if (sent === 0 && uncertain === 0 && !made) return failedResult(error, 'line_add_album_photos');
  const unknown = uncertain > 0
    ? `; ${uncertain} with status uncertain may already be in the album: check with line_get_albums with id before adding them again`
    : '';
  const summary = `${made ? 'created the album, ' : ''}added ${sent} of ${files.length} photos, then stopped: ${clipLine(error, 200)}; photos with status sent are in the album — never add them again${unknown}`;
  return { outcome: 'partial', summary, notice: { key: 'agent.outcome.partial', vars: { tool: 'line_add_album_photos', detail: clipLine(error, 200) } } };
}

function interpretWrite(tool: WriteTool, text: string, isError: boolean): InterpretedResult {
  if (isError) return failedResult(errorMessage(text), tool);
  const embedded = embeddedError(text);
  const plan = asRecord(parseJsonValue(text));
  if (plan?.dry_run === true) return { outcome: 'succeeded', summary: 'previewed; nothing was changed' };
  if (plan && tool === 'line_add_album_photos') return interpretAlbumAdd(plan);
  if (plan?.sent === true && plan.error) {
    const detail = clipLine(str(plan.message) || str(plan.error), 200);
    return { outcome: 'partial', summary: `LINE did part of it: ${detail}`, notice: { key: 'agent.outcome.partial', vars: { tool, detail } } };
  }
  if (embedded) return failedResult(embedded, tool);
  if (plan?.sent === true) return { outcome: 'succeeded', summary: 'LINE did it; do not repeat it' };
  return { outcome: 'succeeded', summary: '' };
}

const TITLE_KEYS: Readonly<Record<WriteTool, string>> = {
  line_add_note: 'agent.tool.line.addNote',
  line_comment_note: 'agent.tool.line.commentNote',
  line_edit_note: 'agent.tool.line.editNote',
  line_delete_note: 'agent.tool.line.deleteNote',
  line_add_album_photos: 'agent.tool.line.addAlbumPhotos',
  line_delete_album: 'agent.tool.line.deleteAlbum',
};

function writeContract(tool: WriteTool): ToolContract {
  const realRisk: ToolRisk = tool === 'line_delete_note' || tool === 'line_delete_album' ? 'destructive' : 'external';
  const risk = (args: Args): ToolRisk => (isDryRun(args) ? 'read' : realRisk);
  return {
    risk,
    boundary: (args) => boundaryForRisk(risk(args)),
    confirm: (args) => confirmForRisk(risk(args)),
    interpret: (text, isError) => interpretWrite(tool, text, isError),
    targetKey: (raw) => {
      const args = withTo(raw);
      switch (tool) {
        case 'line_add_note':
        case 'line_comment_note':
        case 'line_edit_note':
          return accountKey(args, `${tool}:${str(args.to)}:${idOf(tool, args)}:${digest16(str(args.message))}`);
        case 'line_add_album_photos':
          return accountKey(args, `${tool}:${str(args.to)}:${idOf(tool, args) || `title:${digest16(str(args.title))}`}:${digest16(listOf(args.file).join('\n'))}`);
        default:
          return accountKey(args, targetKey(tool, args));
      }
    },
    extractFacts: (args, text) => (isDryRun(args) ? extractFacts(tool, withTo(args), text) : []),
    describe: (raw, ledger): DescribedRow[] => {
      const args = withTo(raw);
      return [actionRow(tool, args), ...accountRows(args), recipientRow(args, ledger), ...contentRows(tool, args, ledger)];
    },
    label: (args) => `${actionRow(tool, args).value} in ${str(withTo(args).to)}`,
    titleKey: TITLE_KEYS[tool],
  };
}

type DownloadTool = 'line_download_note_media' | 'line_download_album';

function downloadContract(tool: DownloadTool): ToolContract {
  const what = tool === 'line_download_note_media' ? 'download the photos of a LINE note' : 'download photos of a LINE album';
  const scope = (args: Args): string => [str(timelineArg(args, 'chat', 'chat_id')), idOf(tool, args), ...photosOf(args)].filter(Boolean).join(' ');
  return {
    risk: () => 'reversible',
    boundary: () => null,
    confirm: () => 'never',
    interpret: (text, isError) => interpretRows(tool, 'downloaded', text, isError),
    targetKey: (args) => accountKey(args, `${tool}:${scope(args)}:${str(args.limit)}`),
    describe: (args): DescribedRow[] => [{ key: 'action', value: what }, { key: 'content', value: escapeText(scope(args)) }],
    label: (args) => `${what} (${scope(args)})`,
    titleKey: tool === 'line_download_note_media' ? 'agent.tool.line.downloadNoteMedia' : 'agent.tool.line.downloadAlbum',
  };
}

export const LINE_TIMELINE_CONTRACTS: Readonly<Record<string, ToolContract>> = {
  line_add_note: writeContract('line_add_note'),
  line_comment_note: writeContract('line_comment_note'),
  line_edit_note: writeContract('line_edit_note'),
  line_delete_note: writeContract('line_delete_note'),
  line_add_album_photos: writeContract('line_add_album_photos'),
  line_delete_album: writeContract('line_delete_album'),
  line_download_note_media: downloadContract('line_download_note_media'),
  line_download_album: downloadContract('line_download_album'),
};
