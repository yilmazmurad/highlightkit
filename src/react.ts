import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from "react";
import { Highlighter, type HighlighterOptions, type HighlighterSnapshot, type Match } from "./highlighter.js";
import type { HighlightQuery, SearchOptions } from "./search.js";
import { isHighlightSupported } from "./support.js";

export interface UseTextHighlightOptions extends HighlighterOptions {
  /** When `false`, highlights are cleared and no search runs. Default `true`. */
  enabled?: boolean | undefined;
}

export interface UseTextHighlightResult {
  /** Number of matches. */
  readonly count: number;
  /** Active match index, or `-1`. */
  readonly activeIndex: number;
  readonly activeMatch: Match | null;
  readonly matches: readonly Match[];
  /** `false` if the browser lacks the CSS Custom Highlight API. */
  readonly supported: boolean;
  readonly snapshot: HighlighterSnapshot;
  /** Activate the next match (wraps around). */
  readonly next: () => void;
  /** Activate the previous match (wraps around). */
  readonly previous: () => void;
  /** Activate a match by index; `-1` clears the active match. */
  readonly activate: (index: number) => void;
  /** Re-read the DOM and re-run the query. */
  readonly refresh: () => void;
  /** The underlying highlighter, or `null` before mount / on the server. */
  readonly highlighter: Highlighter | null;
}

const SERVER_SNAPSHOT: HighlighterSnapshot = Object.freeze({
  query: null,
  matches: Object.freeze([]) as readonly Match[],
  count: 0,
  activeIndex: -1,
  activeMatch: null,
  supported: false,
});

const noopSubscribe = () => () => {};
const getServerSnapshot = () => SERVER_SNAPSHOT;

const OPTION_KEYS = [
  "caseSensitive", "wholeWord", "ignoreDiacritics", "regex", "regexFlags", "limit",
  "skipHidden", "filter", "isBlock", "breakOnBr",
  "name", "activeName", "priority", "activePriority", "semanticType", "observe", "activateFirst", "scrollIntoView",
  "registry", "env",
] as const;

/** Stable key for option objects so inline literals don't recreate the highlighter every render. */
function optionsKey(options: UseTextHighlightOptions): string {
  return OPTION_KEYS.map((k) => {
    const v = options[k];
    if (typeof v === "function") return `fn:${v}`;
    if (v && typeof v === "object") {
      try {
        return JSON.stringify(v, (_k, val: unknown) => (typeof val === "function" ? `fn:${String(val)}` : val));
      } catch {
        return "obj";
      }
    }
    return String(v);
  }).join("|");
}

type RootTarget = RefObject<HTMLElement | null> | HTMLElement | null | undefined;

/**
 * Highlights `query` inside the element referenced by `root` using the CSS Custom
 * Highlight API, without touching the DOM React manages.
 *
 * `root` may be a ref object or the element itself (e.g. from a callback ref stored in state).
 */
export function useTextHighlight(
  root: RootTarget,
  query: HighlightQuery | null | undefined,
  options: UseTextHighlightOptions = {},
): UseTextHighlightResult {
  const key = optionsKey(options);
  const stableOptions = useMemo(() => ({ ...options }), [key]);

  const [element, setElement] = useState<HTMLElement | null>(null);
  const [highlighter, setHighlighter] = useState<Highlighter | null>(null);

  const isRef = root !== null && root !== undefined && typeof root === "object" && "current" in root;

  // Resolve the root element after every commit so refs populated by React are picked up.
  useEffect(() => {
    const el = isRef ? (root as RefObject<HTMLElement | null>).current : ((root as HTMLElement | null | undefined) ?? null);
    setElement((prev) => (prev === el ? prev : el));
  });

  useEffect(() => {
    if (!element) {
      setHighlighter(null);
      return;
    }
    const h = new Highlighter(element, stableOptions);
    setHighlighter(h);
    return () => {
      h.destroy();
      setHighlighter((cur) => (cur === h ? null : cur));
    };
  }, [element, stableOptions]);

  const enabled = options.enabled ?? true;
  const regexSource = query instanceof RegExp ? `${query.source}/${query.flags}` : query;

  useEffect(() => {
    // The instance can already be destroyed when options changed in the same
    // commit; the replacement instance is handled by the next run.
    if (!highlighter || highlighter.destroyed) return;
    if (!enabled || query === null || query === undefined) {
      highlighter.clear();
      return;
    }
    highlighter.search(query);
    }, [highlighter, regexSource, enabled]);

  const subscribe = useCallback(
    (cb: () => void) => (highlighter ? highlighter.subscribe(cb) : noopSubscribe()),
    [highlighter],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    highlighter ? highlighter.getSnapshot : getServerSnapshot,
    getServerSnapshot,
  );

  const next = useCallback(() => {
    highlighter?.next();
  }, [highlighter]);
  const previous = useCallback(() => {
    highlighter?.previous();
  }, [highlighter]);
  const activate = useCallback(
    (index: number) => {
      highlighter?.activate(index);
    },
    [highlighter],
  );
  const refresh = useCallback(() => {
    highlighter?.refresh();
  }, [highlighter]);

  return {
    count: snapshot.count,
    activeIndex: snapshot.activeIndex,
    activeMatch: snapshot.activeMatch,
    matches: snapshot.matches,
    supported: highlighter ? snapshot.supported : isHighlightSupported(),
    snapshot,
    next,
    previous,
    activate,
    refresh,
    highlighter,
  };
}

const supportSubscribe = () => () => {};
const supportServer = () => false;

/** `true` when the CSS Custom Highlight API is available; `false` during SSR and hydration. */
export function useHighlightSupport(): boolean {
  return useSyncExternalStore(supportSubscribe, () => isHighlightSupported(), supportServer);
}

export type { HighlighterSnapshot, Match, HighlightQuery, SearchOptions };
