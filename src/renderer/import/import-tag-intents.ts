/**
 * Tag for an import that paused on a conflict (tag-view drops and pastes).
 * The conflict resolver takes it by import id and tags the finished assets.
 */
const pending = new Map<string, string>();
const MAX_PENDING = 50;

export function rememberImportTag(importId: string, tagId: string): void {
  pending.set(importId, tagId);
  while (pending.size > MAX_PENDING) pending.delete(pending.keys().next().value!);
}

export function takeImportTag(importId: string): string | null {
  const tagId = pending.get(importId) ?? null;
  pending.delete(importId);
  return tagId;
}
