export const UNTRIED: readonly string[] = [
  'clickup', 'todoist', 'ticktick', 'readwise', 'raindrop', 'miro', 'invos',
  'share-menu',
  'line-trigger-accounts',
];

export const SHOWS_UNTRIED = '--yobi-shows-untried';

export function isOffered(id: string, showsUntried: boolean): boolean {
  return showsUntried || !UNTRIED.includes(id);
}
