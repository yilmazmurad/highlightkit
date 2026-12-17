export { isHighlightSupported, getHighlightRegistry, getHighlightConstructor, type HighlightEnvironment } from "./support.js";
export {
  buildTextMap,
  rangeFromOffsets,
  locate,
  offsetFromPoint,
  defaultIsBlock,
  type TextMap,
  type TextMapOptions,
  type TextSegment,
  type DomPoint,
} from "./textmap.js";
export { findMatches, fold, escapeRegExp, InvalidQueryError, type HighlightQuery, type SearchOptions, type TextMatch } from "./search.js";
export { HighlightRegistryClient, type RegistryOptions, type SetHighlightOptions } from "./registry.js";
export {
  Highlighter,
  createHighlighter,
  highlightText,
  type Match,
  type HighlighterOptions,
  type HighlighterSnapshot,
  type HighlighterListener,
} from "./highlighter.js";
