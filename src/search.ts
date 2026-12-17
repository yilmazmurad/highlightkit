/** A query: literal text or a regular expression. */
export type HighlightQuery = string | RegExp;

export interface SearchOptions {
  /** Match case-sensitively. Default `false`. Ignored for RegExp queries (use their own flags). */
  caseSensitive?: boolean | undefined;
  /** Match whole words only (Unicode-aware word boundaries). Default `false`. Ignored for RegExp queries. */
  wholeWord?: boolean | undefined;
  /**
   * Ignore diacritics: `"cafe"` matches `"café"`, `"istanbul"` matches `"İstanbul"`.
   * Default `false`. Literal queries only.
   */
  ignoreDiacritics?: boolean | undefined;
  /** Treat a string query as a regular expression source. Default `false`. */
  regex?: boolean | undefined;
  /** Flags used when `regex` is true. Default `"u"`; `"i"` is added unless `caseSensitive`. */
  regexFlags?: string | undefined;
  /** Maximum number of matches to return. Default: unlimited. */
  limit?: number | undefined;
}

/** Half-open interval `[start, end)` in a {@link TextMap}'s text. */
export interface TextMatch {
  readonly start: number;
  readonly end: number;
}

export class InvalidQueryError extends SyntaxError {
  override readonly name = "InvalidQueryError";
}

const WORD_CHAR = "[\\p{L}\\p{N}\\p{M}_]";

export function escapeRegExp(source: string): string {
  return source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface Folded {
  readonly text: string;
  /** folded index -> original index (length + 1 entries, last = original length) */
  readonly map: number[];
}

function foldChar(ch: string, caseSensitive: boolean, ignoreDiacritics: boolean): string {
  let out = ch;
  if (ignoreDiacritics) out = out.normalize("NFD").replace(/\p{M}+/gu, "");
  if (!caseSensitive) {
    // Default Unicode lowercasing turns "İ" (U+0130) into "i" + combining dot
    // above, which would stop "istanbul" from matching "İstanbul". Map it to "i".
    out = out === "İ" ? "i" : out.toLowerCase();
  }
  return out;
}

/**
 * Folds `input` while remembering, for every folded UTF-16 code unit, the index of
 * the original code unit it came from. This keeps offsets valid even when case
 * folding or diacritic stripping changes the string length (e.g. `"İ"` → `"i̇"`).
 */
export function fold(input: string, caseSensitive: boolean, ignoreDiacritics: boolean): Folded {
  if (caseSensitive && !ignoreDiacritics) {
    const map = new Array<number>(input.length + 1);
    for (let i = 0; i <= input.length; i++) map[i] = i;
    return { text: input, map };
  }
  let text = "";
  const map: number[] = [];
  let i = 0;
  while (i < input.length) {
    const cp = (input.codePointAt(i) ?? 0);
    const ch = String.fromCodePoint(cp);
    const folded = foldChar(ch, caseSensitive, ignoreDiacritics);
    for (let k = 0; k < folded.length; k++) map.push(i);
    text += folded;
    i += ch.length;
  }
  map.push(input.length);
  return { text, map };
}

function compileRegex(query: string | RegExp, options: SearchOptions): RegExp {
  let source: string;
  let flags: string;
  if (query instanceof RegExp) {
    source = query.source;
    flags = query.flags;
  } else {
    source = query;
    flags = options.regexFlags ?? "u";
  }
  if (!flags.includes("g")) flags += "g";
  if (!(query instanceof RegExp) && !options.caseSensitive && !flags.includes("i")) flags += "i";
  try {
    return new RegExp(source, flags);
  } catch (err) {
    throw new InvalidQueryError(`highlightkit: invalid regular expression /${source}/: ${(err as Error).message}`);
  }
}

function findRegex(text: string, re: RegExp, limit: number): TextMatch[] {
  const out: TextMatch[] = [];
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      // Avoid infinite loops and meaningless empty highlights.
      re.lastIndex = m.index + ((text.codePointAt(m.index) ?? 0) > 0xffff ? 2 : 1);
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
    if (out.length >= limit) break;
  }
  return out;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && new RegExp(WORD_CHAR, "u").test(ch);
}

function charBefore(text: string, index: number): string | undefined {
  if (index <= 0) return undefined;
  const prev = text.charCodeAt(index - 1);
  if (prev >= 0xdc00 && prev <= 0xdfff && index >= 2) return text.slice(index - 2, index);
  return text[index - 1];
}

function charAt(text: string, index: number): string | undefined {
  if (index >= text.length) return undefined;
  const cp = text.codePointAt(index) ?? 0;
  return String.fromCodePoint(cp);
}

/**
 * Finds all non-overlapping occurrences of `query` in `text`.
 * Returns intervals in `text` coordinates, in document order.
 */
export function findMatches(text: string, query: HighlightQuery, options: SearchOptions = {}): TextMatch[] {
  const limit = options.limit ?? Infinity;
  if (limit <= 0) return [];
  if (typeof query === "string" && query.length === 0) return [];
  if (query instanceof RegExp || options.regex) {
    return findRegex(text, compileRegex(query, options), limit);
  }

  const caseSensitive = options.caseSensitive ?? false;
  const ignoreDiacritics = options.ignoreDiacritics ?? false;
  const wholeWord = options.wholeWord ?? false;
  const hay = fold(text, caseSensitive, ignoreDiacritics);
  const needle = fold(query, caseSensitive, ignoreDiacritics).text;
  if (needle.length === 0) return [];

  const out: TextMatch[] = [];
  let from = 0;
  while (from <= hay.text.length - needle.length) {
    const idx = hay.text.indexOf(needle, from);
    if (idx === -1) break;
    const fEnd = idx + needle.length;
    from = fEnd;
    const start = hay.map[idx] ?? idx;
    let end = hay.map[fEnd] ?? fEnd;
    // Include trailing combining marks that belong to the last matched character.
    if (ignoreDiacritics) {
      while (end < text.length && /\p{M}/u.test(charAt(text, end) ?? "")) end += (charAt(text, end) ?? "").length;
    }
    if (wholeWord) {
      if (isWordChar(charBefore(text, start)) || isWordChar(charAt(text, end))) continue;
    }
    if (end > start) out.push({ start, end });
    if (out.length >= limit) break;
  }
  return out;
}
