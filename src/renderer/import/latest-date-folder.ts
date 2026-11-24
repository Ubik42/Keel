import type { ManagedFolderSummary } from "../../shared/asset-types";

type DateParts = { year: number; month: number; day: number };

/**
 * Date a single path segment adds. Whole dates (`2026-11-24`, `20261124`,
 * `2026年11月`, `2026.11`) and parts under a dated parent (`2026` › `11` or
 * `11月` › `24` or `24日`) both count.
 */
function segmentDate(segment: string, parent: DateParts | null): DateParts | null {
  const text = segment.trim();
  const full = /^((?:19|20)\d{2})(?:[-_. 年]?(0?[1-9]|1[0-2])月?(?:[-_. ]?(0?[1-9]|[12]\d|3[01])[日号]?)?)?年?$/u.exec(text)
    ?? /^((?:19|20)\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])?$/u.exec(text);
  if (full) {
    return { year: Number(full[1]), month: full[2] ? Number(full[2]) : 0, day: full[3] ? Number(full[3]) : 0 };
  }
  if (!parent) return null;
  if (parent.month === 0) {
    const month = /^(0?[1-9]|1[0-2])月?$/u.exec(text);
    return month ? { ...parent, month: Number(month[1]) } : null;
  }
  if (parent.day === 0) {
    const day = /^(0?[1-9]|[12]\d|3[01])[日号]?$/u.exec(text);
    return day ? { ...parent, day: Number(day[1]) } : null;
  }
  return null;
}

const dateKey = (date: DateParts) => date.year * 10_000 + date.month * 100 + date.day;

/**
 * The managed folder whose name gives the latest date not after `now`, e.g.
 * `2026/11` or `2026/11/24`. A folder counts only when its own name is a date
 * part, so `2026/01/朋友圈整理` is not a dated folder. Ties go to the deeper
 * folder. Null when the library has no dated folder.
 */
export function latestDateFolder(
  folders: readonly ManagedFolderSummary[],
  now: Date,
): ManagedFolderSummary | null {
  const limit = dateKey({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() });
  let best: { folder: ManagedFolderSummary; key: number; depth: number } | null = null;
  for (const folder of folders) {
    const segments = folder.relativePath.split("/").filter(Boolean);
    let date: DateParts | null = null;
    let lastIsDate = false;
    for (const segment of segments) {
      const next = segmentDate(segment, date);
      lastIsDate = next !== null;
      if (next) date = next;
    }
    if (!date || !lastIsDate) continue;
    const key = dateKey(date);
    if (key > limit) continue;
    if (!best || key > best.key || (key === best.key && segments.length > best.depth)) {
      best = { folder, key, depth: segments.length };
    }
  }
  return best?.folder ?? null;
}
