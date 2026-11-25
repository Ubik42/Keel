/**
 * Import conflict dialog orchestration.
 * Name conflicts are always renamed automatically (keep both); only content
 * duplicates can ask, unless a decision for them is remembered.
 */

import type { ImportConflictPlan } from '../../shared/protocol/responses';
import type {
  ImportConflictPreferences,
  RememberedDuplicateDecision,
  RememberedNameConflictDecision,
} from './import-conflict-preferences';

export type ImportConflictPhase = 'name' | 'duplicate';

export type ImportConflictPresentation = {
  readonly nameDecision: RememberedNameConflictDecision;
  readonly duplicateDecision: RememberedDuplicateDecision;
  /** null = auto-resolve without showing a dialog */
  readonly phase: ImportConflictPhase | null;
};

export function resolveImportConflictPresentation(
  plan: ImportConflictPlan,
  prefs: ImportConflictPreferences,
  defaults: {
    nameDecision: RememberedNameConflictDecision;
    duplicateDecision: RememberedDuplicateDecision;
  } = {
    nameDecision: 'keep-both',
    duplicateDecision: 'skip',
  },
): ImportConflictPresentation {
  const needsDuplicate = plan.suspectedDuplicateCount > 0;
  // A name conflict never asks and is never a replace or skip: the import
  // keeps both and renames the new file. Remembered name decisions are ignored.
  const nameDecision: RememberedNameConflictDecision = 'keep-both';
  const duplicateDecision = prefs.duplicate ?? defaults.duplicateDecision;
  const duplicateRemembered = prefs.duplicate !== null;

  if (needsDuplicate && !duplicateRemembered) {
    return { nameDecision, duplicateDecision, phase: 'duplicate' };
  }
  return { nameDecision, duplicateDecision, phase: null };
}

export function nextImportConflictPhaseAfterName(
  plan: ImportConflictPlan,
  prefs: ImportConflictPreferences,
): ImportConflictPhase | null {
  if (plan.suspectedDuplicateCount > 0 && prefs.duplicate === null) {
    return 'duplicate';
  }
  return null;
}
