import { HighlightRegistryClient } from "./registry.js";
import type { HighlightEnvironment } from "./support.js";
import { buildTextMap, offsetFromPoint, rangeFromOffsets, type TextMap, type TextMapOptions } from "./textmap.js";
import { findMatches, type HighlightQuery, type SearchOptions } from "./search.js";

/** One occurrence found in the DOM. */
export interface Match {
  /** Zero-based index in document order. */
  readonly index: number;
  /** Start offset in the flattened text. */
  readonly start: number;
  /** End offset in the flattened text. */
  readonly end: number;
  /** The matched text (from the DOM, with original casing/diacritics). */
  readonly text: string;
  /** Live DOM range covering the match; may span several elements. */
  readonly range: Range;
}

export interface HighlighterSnapshot {
  readonly query: HighlightQuery | null;
  readonly matches: readonly Match[];
  readonly count: number;
  /** Index of the active match, or `-1` when there is none. */
  readonly activeIndex: number;
  readonly activeMatch: Match | null;
  /** `false` when the CSS Custom Highlight API is unavailable (matches are still computed). */
  readonly supported: boolean;
}

export interface HighlighterOptions extends SearchOptions, TextMapOptions {
  /** Highlight name for all matches; styled with `::highlight(<name>)`. Default `"hk-matches"`. */
  name?: string | undefined;
  /** Highlight name for the active match. Default `"<name>-active"`. */
  activeName?: string | undefined;
  /** Priority of the matches highlight. Default `0`. */
  priority?: number | undefined;
  /** Priority of the active-match highlight. Default `1`. */
  activePriority?: number | undefined;
  /** Register the matches as `type: "highlight"` for assistive tech. Default `true`. */
  semanticType?: boolean | undefined;
  /** Re-run the search when the root's DOM changes (MutationObserver). Default `true`. */
  observe?: boolean | undefined;
  /** Activate the first match automatically when searching. Default `false`. */
  activateFirst?: boolean | undefined;
  /** Scroll the active match into view. Default `false`. */
  scrollIntoView?: boolean | ScrollIntoViewOptions | undefined;
  /** Shared registry client (e.g. to share ownership tracking). */
  registry?: HighlightRegistryClient | undefined;
  env?: HighlightEnvironment | undefined;
}

export type HighlighterListener = (snapshot: HighlighterSnapshot) => void;

const SEARCH_KEYS = ["caseSensitive", "wholeWord", "ignoreDiacritics", "regex", "regexFlags", "limit"] as const;

function pickSearch(o: SearchOptions): SearchOptions {
  const out: SearchOptions = {};
  for (const k of SEARCH_KEYS) {
    if (o[k] !== undefined) (out as Record<string, unknown>)[k] = o[k];
  }
  return out;
}

/**
 * Finds and highlights text inside a root element using the CSS Custom Highlight API.
 * The DOM is never modified: matches become `Range`s registered in `CSS.highlights`.
 */
export class Highlighter {
  readonly root: Node;
  readonly name: string;
  readonly activeName: string;
  readonly #registry: HighlightRegistryClient;
  readonly #ownsRegistry: boolean;
  #options: HighlighterOptions;
  #query: HighlightQuery | null = null;
  #search: SearchOptions;
  #map: TextMap | undefined;
  #matches: Match[] = [];
  #activeIndex = -1;
  #snapshot: HighlighterSnapshot;
  #listeners = new Set<HighlighterListener>();
  #observer: MutationObserver | undefined;
  #refreshQueued = false;
  #destroyed = false;

  constructor(root: Node, options: HighlighterOptions = {}) {
    this.root = root;
    this.#options = { ...options };
    this.name = options.name ?? "hk-matches";
    this.activeName = options.activeName ?? `${this.name}-active`;
    if (this.name === this.activeName) throw new TypeError("highlightkit: name and activeName must differ");
    this.#ownsRegistry = options.registry === undefined;
    this.#registry =
      options.registry ?? new HighlightRegistryClient(options.env !== undefined ? { env: options.env } : {});
    this.#search = pickSearch(options);
    this.#snapshot = this.#buildSnapshot();
  }

  get supported(): boolean {
    return this.#registry.supported;
  }

  get destroyed(): boolean {
    return this.#destroyed;
  }

  /** Current immutable snapshot (referentially stable until something changes). */
  getSnapshot = (): HighlighterSnapshot => this.#snapshot;

  /** Server snapshot: always empty, used by React during SSR/hydration. */
  getServerSnapshot = (): HighlighterSnapshot => EMPTY_SNAPSHOT;

  subscribe = (listener: HighlighterListener): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  get matches(): readonly Match[] {
    return this.#matches;
  }

  get activeIndex(): number {
    return this.#activeIndex;
  }

  get query(): HighlightQuery | null {
    return this.#query;
  }

  /** Flattened text used for the last search (rebuilt on demand). */
  getText(): string {
    this.#map ??= buildTextMap(this.root, this.#options);
    return this.#map.text;
  }

  /**
   * Searches for `query`. An empty string or `null` clears all highlights.
   * `options` override the search options given to the constructor for this and later searches.
   */
  search(query: HighlightQuery | null, options?: SearchOptions): HighlighterSnapshot {
    this.#assertAlive();
    if (options) this.#search = { ...this.#search, ...pickSearch(options) };
    this.#query = query === "" ? null : query;
    this.#activeIndex = -1;
    this.#recompute(true);
    if (this.#options.activateFirst && this.#matches.length > 0) {
      this.activate(0);
    }
    return this.#snapshot;
  }

  /** Re-reads the DOM and re-runs the current query, keeping the active index when possible. */
  refresh(): HighlighterSnapshot {
    this.#assertAlive();
    this.#recompute(false);
    return this.#snapshot;
  }

  /** Makes match `index` active. Out-of-range indices clear the active match. */
  activate(index: number): Match | null {
    this.#assertAlive();
    const next = Number.isInteger(index) && index >= 0 && index < this.#matches.length ? index : -1;
    if (next !== this.#activeIndex) {
      this.#activeIndex = next;
      this.#paint();
      this.#emit();
    }
    const match = next === -1 ? undefined : this.#matches[next];
    if (match && this.#options.scrollIntoView) this.#scrollTo(match);
    return match ?? null;
  }

  /** Activates the next match, wrapping around. Activates the first match if none is active. */
  next(): Match | null {
    const n = this.#matches.length;
    if (n === 0) return this.activate(-1);
    return this.activate(this.#activeIndex === -1 ? 0 : (this.#activeIndex + 1) % n);
  }

  /** Activates the previous match, wrapping around. Activates the last match if none is active. */
  previous(): Match | null {
    const n = this.#matches.length;
    if (n === 0) return this.activate(-1);
    return this.activate(this.#activeIndex === -1 ? n - 1 : (this.#activeIndex - 1 + n) % n);
  }

  /**
   * Selects the match (if any) containing the current text selection / a DOM point,
   * e.g. to continue "find" from where the user clicked. Returns the activated match or `null`.
   */
  activateAt(node: Node, offset: number): Match | null {
    this.#assertAlive();
    this.#map ??= buildTextMap(this.root, this.#options);
    const pos = offsetFromPoint(this.#map, node, offset);
    if (pos === undefined) return null;
    const m = this.#matches.find((x) => pos >= x.start && pos <= x.end);
    return m ? this.activate(m.index) : null;
  }

  /** Removes all highlights and forgets the query. The instance stays usable. */
  clear(): void {
    this.#assertAlive();
    this.#query = null;
    this.#matches = [];
    this.#activeIndex = -1;
    this.#registry.delete(this.name);
    this.#registry.delete(this.activeName);
    this.#emit();
  }

  /** Clears highlights, stops observing and releases listeners. */
  destroy(): void {
    if (this.#destroyed) return;
    this.clear();
    this.#destroyed = true;
    this.#observer?.disconnect();
    this.#observer = undefined;
    this.#listeners.clear();
    if (this.#ownsRegistry) this.#registry.dispose();
  }

  #assertAlive(): void {
    if (this.#destroyed) throw new Error("highlightkit: Highlighter has been destroyed");
  }

  #recompute(resetActive: boolean): void {
    this.#map = buildTextMap(this.root, this.#options);
    const previousActive = resetActive ? undefined : this.#matches[this.#activeIndex];
    const query = this.#query;
    const matches: Match[] = [];
    if (query !== null) {
      for (const tm of findMatches(this.#map.text, query, this.#search)) {
        const range = rangeFromOffsets(this.#map, tm.start, tm.end);
        if (!range) continue;
        matches.push({
          index: matches.length,
          start: tm.start,
          end: tm.end,
          text: this.#map.text.slice(tm.start, tm.end),
          range,
        });
      }
    }
    this.#matches = matches;
    if (resetActive) {
      this.#activeIndex = -1;
    } else if (previousActive) {
      const same = matches.findIndex((m) => m.start === previousActive.start && m.end === previousActive.end);
      this.#activeIndex = same !== -1 ? same : Math.min(this.#activeIndex, matches.length - 1);
    }
    this.#paint();
    this.#ensureObserver();
    this.#emit();
  }

  #paint(): void {
    if (this.#query === null || this.#matches.length === 0) {
      this.#registry.delete(this.name);
      this.#registry.delete(this.activeName);
      return;
    }
    const semantic = this.#options.semanticType ?? true;
    this.#registry.set(
      this.name,
      this.#matches.map((m) => m.range),
      { priority: this.#options.priority ?? 0, ...(semantic ? { type: "highlight" as const } : {}) },
    );
    const active = this.#matches[this.#activeIndex];
    if (active) {
      this.#registry.set(this.activeName, [active.range], { priority: this.#options.activePriority ?? 1 });
    } else {
      this.#registry.delete(this.activeName);
    }
  }

  #scrollTo(match: Match): void {
    const node = match.range.startContainer;
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
    if (el && typeof el.scrollIntoView === "function") {
      const opt = this.#options.scrollIntoView;
      el.scrollIntoView(typeof opt === "object" ? opt : { block: "center" });
    }
  }

  #ensureObserver(): void {
    if (this.#observer || this.#query === null) return;
    if ((this.#options.observe ?? true) === false) return;
    const view = (this.root.nodeType === 9 ? (this.root as Document).defaultView : this.root.ownerDocument?.defaultView) ?? undefined;
    const MO = view?.MutationObserver ?? (typeof MutationObserver === "function" ? MutationObserver : undefined);
    if (!MO) return;
    this.#observer = new MO(() => this.#queueRefresh());
    this.#observer.observe(this.root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ["hidden", "aria-hidden", "style", "class"] });
  }

  #queueRefresh(): void {
    if (this.#refreshQueued || this.#destroyed) return;
    this.#refreshQueued = true;
    queueMicrotask(() => {
      this.#refreshQueued = false;
      if (!this.#destroyed && this.#query !== null) this.#recompute(false);
    });
  }

  #buildSnapshot(): HighlighterSnapshot {
    return Object.freeze({
      query: this.#query,
      matches: Object.freeze([...this.#matches]),
      count: this.#matches.length,
      activeIndex: this.#activeIndex,
      activeMatch: this.#matches[this.#activeIndex] ?? null,
      supported: this.supported,
    });
  }

  #emit(): void {
    this.#snapshot = this.#buildSnapshot();
    for (const l of [...this.#listeners]) l(this.#snapshot);
  }
}

const EMPTY_SNAPSHOT: HighlighterSnapshot = Object.freeze({
  query: null,
  matches: Object.freeze([]) as readonly Match[],
  count: 0,
  activeIndex: -1,
  activeMatch: null,
  supported: false,
});

/** Creates a {@link Highlighter} for `root`. */
export function createHighlighter(root: Node, options?: HighlighterOptions): Highlighter {
  return new Highlighter(root, options);
}

/**
 * One-shot helper: highlights `query` inside `root` and returns a cleanup function
 * that removes the highlights again.
 */
export function highlightText(root: Node, query: HighlightQuery, options?: HighlighterOptions): () => void {
  const h = new Highlighter(root, { ...options, observe: false });
  h.search(query);
  return () => h.destroy();
}
