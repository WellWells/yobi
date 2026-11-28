/**
 * How the notes and albums tools and their action-gate contract read a parameter that has older
 * names (comment / comment_id, id / post_id / note_id, photo / photos / photo_ids, to / chat /
 * chat_id). Both sides must take the same value: the confirmation names what a call deletes, so a
 * gate that read `comment_id` while the tool read an empty `comment` would show "delete a comment"
 * and the tool would delete the whole note. Models fill optional fields with "" or [], so an empty
 * value counts as not given and the next name is read. No imports: the gate and the tools share it.
 */

/** The value of the first of `names` the call gives: not undefined, null, '' or an empty list. */
export function timelineArg(args: Readonly<Record<string, unknown>>, ...names: string[]): unknown {
  for (const name of names) {
    const value = args[name];
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    return value;
  }
  return undefined;
}
