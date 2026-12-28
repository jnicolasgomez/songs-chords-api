/**
 * Uids present in the saved `shared_with` that were not there before, so that
 * re-saving a resource never notifies the same collaborator twice.
 */
export function addedCollaborators(
  before: string[] | undefined,
  after: string[] | undefined,
  ownerUid: string,
): string[] {
  const previous = new Set(before ?? []);
  return [...new Set(after ?? [])].filter((uid) => uid !== ownerUid && !previous.has(uid));
}
