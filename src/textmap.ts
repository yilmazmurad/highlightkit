/** A text node and where its content lives inside the concatenated text. */
export interface TextSegment {
  readonly node: Text;
  /** Inclusive start offset in the concatenated text. */
  readonly start: number;
  /** Exclusive end offset in the concatenated text. */
  readonly end: number;
}

/**
 * Flattened view of all visible text under a root. `text` is the concatenation of
 * the segments, with a `\n` separator inserted wherever the text crosses a block
 * boundary, so words from different blocks are never glued together.
 */
export interface TextMap {
  readonly root: Node;
  readonly text: string;
  readonly segments: readonly TextSegment[];
}

export interface TextMapOptions {
  /** Skip subtrees that are not rendered (hidden, aria-hidden, display:none, visibility:hidden). Default `true`. */
  skipHidden?: boolean | undefined;
  /**
   * Predicate deciding whether an element and its descendants are indexed.
   * Return `false` to skip the subtree (e.g. `<script>`, UI chrome).
   */
  filter?: ((element: Element) => boolean) | undefined;
  /** Custom block-boundary detection. Receives the element, not the root. */
  isBlock?: ((element: Element) => boolean) | undefined;
  /** Treat `<br>` as a line break. Default `true`. */
  breakOnBr?: boolean | undefined;
}

const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "TITLE", "IFRAME", "OBJECT", "CANVAS", "SVG", "MATH"]);

const BLOCK_TAGS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BODY", "CAPTION", "DD", "DETAILS", "DIALOG", "DIV", "DL", "DT",
  "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "FORM", "H1", "H2", "H3", "H4", "H5", "H6", "HEADER", "HGROUP",
  "HR", "LI", "MAIN", "MENU", "NAV", "OL", "P", "PRE", "SECTION", "SUMMARY", "TABLE", "TBODY", "TD", "TFOOT",
  "TH", "THEAD", "TR", "UL",
]);

const BLOCK_DISPLAYS = new Set([
  "block", "flex", "grid", "flow-root", "list-item", "table", "table-row", "table-cell", "table-caption",
  "table-row-group", "table-header-group", "table-footer-group",
]);

/** Default block detection: block-level tags, or an inline tag whose computed `display` is block-like. */
export function defaultIsBlock(element: Element): boolean {
  if (BLOCK_TAGS.has(element.tagName.toUpperCase())) return true;
  const view = element.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === "function") {
    try {
      const display = view.getComputedStyle(element).display;
      if (display && BLOCK_DISPLAYS.has(display)) return true;
    } catch {
      // getComputedStyle may throw in exotic environments; fall back to tags.
    }
  }
  return false;
}

function isHidden(element: Element): boolean {
  if (element.hasAttribute("hidden")) return true;
  if (element.getAttribute("aria-hidden") === "true") return true;
  if (element.tagName.toUpperCase() === "INPUT" && (element as HTMLInputElement).type === "hidden") return true;
  const view = element.ownerDocument?.defaultView;
  if (view && typeof view.getComputedStyle === "function") {
    try {
      const style = view.getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return true;
    } catch {
      // ignore
    }
  }
  return false;
}

function ownerDocumentOf(root: Node): Document {
  const doc = root.nodeType === 9 ? (root as Document) : root.ownerDocument;
  if (!doc) throw new TypeError("highlightkit: root node has no owner document");
  return doc;
}

/** Builds a {@link TextMap} for `root` (an Element, Document or DocumentFragment). */
export function buildTextMap(root: Node, options: TextMapOptions = {}): TextMap {
  const doc = ownerDocumentOf(root);
  const skipHidden = options.skipHidden ?? true;
  const breakOnBr = options.breakOnBr ?? true;
  const isBlock = options.isBlock ?? defaultIsBlock;
  const filter = options.filter;

  const segments: TextSegment[] = [];
  let text = "";
  let pendingBreak = false;
  let started = false;

  const appendBreak = () => {
    if (started) pendingBreak = true;
  };

  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      const value = (node as Text).data;
      if (value.length === 0) return;
      if (pendingBreak) {
        if (!text.endsWith("\n")) text += "\n";
        pendingBreak = false;
      }
      const start = text.length;
      text += value;
      segments.push({ node: node as Text, start, end: text.length });
      started = true;
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 9 && node.nodeType !== 11) return;
    if (node.nodeType === 1) {
      const el = node as Element;
      const tag = el.tagName.toUpperCase();
      if (SKIPPED_TAGS.has(tag)) return;
      if (filter && !filter(el)) return;
      if (skipHidden && isHidden(el)) return;
      if (tag === "BR") {
        if (breakOnBr) appendBreak();
        return;
      }
      const block = el !== root && isBlock(el);
      if (block) appendBreak();
      for (const child of Array.from(el.childNodes)) visit(child);
      if (block) appendBreak();
      return;
    }
    for (const child of Array.from(node.childNodes)) visit(child);
  };

  // Use the document only to keep a reference alive for typing; traversal is manual.
  void doc;
  visit(root);
  return { root, text, segments };
}

/** A DOM point: text node plus offset inside it. */
export interface DomPoint {
  readonly node: Text;
  readonly offset: number;
}

function segmentAt(map: TextMap, index: number, preferEnd: boolean): TextSegment | undefined {
  const segs = map.segments;
  let lo = 0;
  let hi = segs.length - 1;
  let found: TextSegment | undefined;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segs[mid];
    if (!s) break;
    if (index < s.start) hi = mid - 1;
    else if (index > s.end) lo = mid + 1;
    else if (index === s.end && !preferEnd) lo = mid + 1;
    else if (index === s.start && preferEnd && mid > 0 && segs[mid - 1]?.end === index) {
      // boundary shared by two adjacent inline nodes: prefer the earlier one for an end point
      hi = mid - 1;
    } else {
      found = s;
      break;
    }
  }
  return found;
}

/**
 * Maps an offset in `map.text` to a DOM point. Offsets that fall on a block
 * separator resolve to the end of the preceding text node (for end points) or the
 * start of the following text node (for start points). Returns `undefined` for an empty map.
 */
export function locate(map: TextMap, index: number, kind: "start" | "end" = "start"): DomPoint | undefined {
  const segs = map.segments;
  if (segs.length === 0) return undefined;
  const clamped = Math.max(0, Math.min(index, map.text.length));
  const seg = segmentAt(map, clamped, kind === "end");
  if (seg) return { node: seg.node, offset: clamped - seg.start };
  // On a separator: find neighbours.
  if (kind === "end") {
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      if (s && s.end <= clamped) return { node: s.node, offset: s.node.data.length };
    }
    const first = segs[0];
    return first ? { node: first.node, offset: 0 } : undefined;
  }
  for (const s of segs) {
    if (s.start >= clamped) return { node: s.node, offset: 0 };
  }
  const last = segs[segs.length - 1];
  return last ? { node: last.node, offset: last.node.data.length } : undefined;
}

/** Creates a live DOM `Range` for the half-open text interval `[start, end)`. */
export function rangeFromOffsets(map: TextMap, start: number, end: number): Range | undefined {
  if (end <= start) return undefined;
  const a = locate(map, start, "start");
  const b = locate(map, end, "end");
  if (!a || !b) return undefined;
  const doc = ownerDocumentOf(map.root);
  const range = doc.createRange();
  range.setStart(a.node, Math.min(a.offset, a.node.data.length));
  range.setEnd(b.node, Math.min(b.offset, b.node.data.length));
  if (range.collapsed) return undefined;
  return range;
}

/**
 * Inverse of {@link locate}: maps a DOM point (node + offset, as produced by
 * `Range` boundaries or Selection) back to an offset in `map.text`.
 * Element containers are resolved to the text around the child at `offset`.
 * Returns `undefined` when the point is outside the indexed text.
 */
export function offsetFromPoint(map: TextMap, node: Node, offset: number): number | undefined {
  if (node.nodeType === 3) {
    const seg = map.segments.find((s) => s.node === node);
    if (!seg) return undefined;
    return seg.start + Math.max(0, Math.min(offset, node.textContent?.length ?? 0));
  }
  const children = node.childNodes;
  // Point before child at `offset`: find the first indexed text at or after it.
  const ref = offset < children.length ? children[offset] : undefined;
  if (ref) {
    for (const s of map.segments) {
      if (ref === s.node || ref.contains(s.node) || (ref.compareDocumentPosition(s.node) & 4) !== 0) return s.start;
    }
    return undefined;
  }
  // After the last child: end of the last indexed text inside `node`.
  for (let i = map.segments.length - 1; i >= 0; i--) {
    const s = map.segments[i];
    if (s && (node === s.node || node.contains(s.node))) return s.end;
  }
  return undefined;
}
