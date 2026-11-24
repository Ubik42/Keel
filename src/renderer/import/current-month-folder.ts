import type { ManagedFolderSummary } from "../../shared/asset-types";

export type MonthFolderPlan = {
  /** Existing year folder at the library root, or the name to create. */
  year: ManagedFolderSummary | null;
  yearName: string;
  /** Existing month folder under the year folder, or the name to create. */
  month: ManagedFolderSummary | null;
  monthName: string;
  /** `2026/11` for messages. */
  label: string;
};

/**
 * The floating ball imports into `<year>/<month>` of the system date. An
 * existing `2026` or `2026年` folder at the root and an `11`, `11月` (or `1`,
 * `01`, `1月`) folder under it are reused; missing ones are created as `2026`
 * and `11` (month padded to two digits).
 */
export function currentMonthFolder(folders: readonly ManagedFolderSummary[], now: Date): MonthFolderPlan {
  const yearValue = now.getFullYear();
  const monthValue = now.getMonth() + 1;
  const yearNames = [String(yearValue), `${yearValue}年`];
  const monthNames = [String(monthValue).padStart(2, "0"), String(monthValue), `${monthValue}月`, `${String(monthValue).padStart(2, "0")}月`];
  const pick = (candidates: ManagedFolderSummary[], names: string[]) => {
    for (const name of names) {
      const found = candidates.find((folder) => folder.name === name);
      if (found) return found;
    }
    return null;
  };
  const year = pick(folders.filter((folder) => folder.parentFolderId === null), yearNames);
  const month = year ? pick(folders.filter((folder) => folder.parentFolderId === year.folderId), monthNames) : null;
  const yearName = year?.name ?? yearNames[0]!;
  const monthName = month?.name ?? monthNames[0]!;
  return { year, yearName, month, monthName, label: `${yearName}/${monthName}` };
}
