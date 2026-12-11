const LISTED_ENTRY_RE = /^(?:[-*+•>]\s*)*\[m\d+\](?:\s*\(\d{4}-\d{2}-\d{2}\))?\s+\S/i;

export function isOnlyMemoryEntries(content: string): boolean {
  const lines = content.split('\n').map((line) => line.trim()).filter((line) => line && !/^memory\\?_(?:add|update|forget)\s*[:：]/i.test(line));
  return lines.length > 0 && lines.every((line) => LISTED_ENTRY_RE.test(line));
}

export const MEMORY_ECHO_ERROR = 'The answer is only a line in the format of the saved-memory list ([m…] …), not an answer. '
  + 'Write the answer to the GOAL from what the steps found, in the ANSWER LANGUAGE.';
