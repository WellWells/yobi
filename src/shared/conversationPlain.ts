import { stripConversationMarkers } from './conversationDoc';
import { notionDocParts } from './notion/notionDoc';
import { notionToDisplay, plainNotionTitle, type NotionDisplayLabels } from './notion/notionDisplay';

export function conversationPlainMarkdown(raw: string, notion?: NotionDisplayLabels): string {
  const doc = notion ? notionDocParts(raw) : null;
  if (doc && notion) {
    const body = notionToDisplay(doc.body, notion);
    return `# ${plainNotionTitle(doc.title)}${body ? `\n\n${body}` : ''}`.trim();
  }
  return stripConversationMarkers(raw).replace(/\n{3,}/g, '\n\n').trim();
}
