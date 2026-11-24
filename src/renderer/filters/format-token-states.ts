/**
 * Format filter with include and exclude tokens, like the tag tree. The
 * filter string keeps both: `png, jpg, -gif, -text`. A `-` prefix excludes
 * the format. The older form (all tokens + the exclude flag) still reads as
 * exclusions and is rewritten to `-` tokens on the next chip action.
 */
export type FormatTokenState = "include" | "exclude";

function tokens(formatFilter: string): string[] {
  return formatFilter.split(",").map((token) => token.trim()).filter(Boolean);
}

const clean = (token: string) => token.replace(/^-/, "").replace(/^\./, "").toLowerCase();

export function splitFormatFilter(formatFilter: string, legacyExclude = false): { includes: string[]; excludes: string[] } {
  const includes: string[] = [];
  const excludes: string[] = [];
  for (const token of tokens(formatFilter)) {
    const value = clean(token);
    if (!value) continue;
    if (token.startsWith("-") || legacyExclude) excludes.push(value);
    else includes.push(value);
  }
  return { includes: [...new Set(includes)], excludes: [...new Set(excludes)] };
}

export function joinFormatFilter(includes: readonly string[], excludes: readonly string[]): string {
  return [...includes, ...excludes.map((token) => `-${token}`)].join(", ");
}

/** State of a chip that stands for one or more tokens: all of them included, or all excluded. */
export function formatChipState(formatFilter: string, legacyExclude: boolean, chipTokens: readonly string[]): FormatTokenState | null {
  const { includes, excludes } = splitFormatFilter(formatFilter, legacyExclude);
  const wanted = chipTokens.map((token) => token.toLowerCase());
  if (wanted.length === 0) return null;
  if (wanted.every((token) => includes.includes(token))) return "include";
  if (wanted.every((token) => excludes.includes(token))) return "exclude";
  return null;
}

/**
 * Applies a chip click. Include: a plain click shows only these formats
 * (a second click removes them); Shift adds or removes them. Exclude
 * (right click): adds them to the exclusions, or removes them when already
 * excluded. Exclusions are kept across include clicks.
 */
export function applyFormatChip(
  formatFilter: string,
  legacyExclude: boolean,
  chipTokens: readonly string[],
  mode: FormatTokenState,
  shiftKey = false,
): string {
  const { includes, excludes } = splitFormatFilter(formatFilter, legacyExclude);
  const wanted = chipTokens.map((token) => token.toLowerCase());
  const state = formatChipState(formatFilter, legacyExclude, chipTokens);
  const without = (list: string[]) => list.filter((token) => !wanted.includes(token));
  if (mode === "exclude") {
    return state === "exclude"
      ? joinFormatFilter(includes, without(excludes))
      : joinFormatFilter(without(includes), [...without(excludes), ...wanted]);
  }
  if (state === "include") return joinFormatFilter(without(includes), excludes);
  const nextIncludes = shiftKey ? [...without(includes), ...wanted] : wanted;
  return joinFormatFilter(nextIncludes, without(excludes));
}
