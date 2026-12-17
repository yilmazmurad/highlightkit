**English** | [Türkçe](README.tr.md)

# highlightkit

[![CI](https://github.com/yilmazmurad/highlightkit/actions/workflows/ci.yml/badge.svg)](https://github.com/yilmazmurad/highlightkit/actions/workflows/ci.yml)

Tiny, zero-dependency TypeScript toolkit for the [CSS Custom Highlight API](https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API) (`CSS.highlights` + `::highlight()`). It finds text inside a DOM subtree, turns matches into `Range`s and registers them as named highlights, so search results, find-in-page UIs and annotations can be styled **without adding or wrapping DOM nodes**. Includes match navigation (next/previous active match) and **React 19 hooks**.

## Why?

Highlighting search terms by wrapping them in `<mark>` elements is fragile:

- It **mutates the DOM**, which fights with React, Vue and other virtual-DOM renderers (lost state, reconciliation errors, broken event handlers).
- Matches that **span elements** (`un<b>believ</b>able`) need several wrappers.
- Removing highlights means unwrapping and merging text nodes again.

The CSS Custom Highlight API solves this: you style `Range`s directly with `::highlight(name)`, and the DOM stays untouched. highlightkit handles the tedious parts: flattening text across elements, mapping string offsets back to DOM positions, Unicode-aware matching and keeping highlights in sync when the content changes.

## Features

- 🪶 Zero runtime dependencies, ESM, strict TypeScript, tree-shakeable (`sideEffects: false`).
- 🚫 **No DOM mutation**: matches are live `Range`s registered in `CSS.highlights`.
- 🧩 Matches across inline elements (`<b>`, `<a>`, `<span>`…); block boundaries (`<p>`, `<li>`, `<br>`…) act as separators, so words from different blocks are never glued together.
- 🙈 Skips non-content and hidden subtrees (`<script>`, `<style>`, `[hidden]`, `aria-hidden`, `display:none`), with a custom `filter`.
- 🔤 Literal or `RegExp` queries; case-insensitive by default (including Turkish `İ` ↔ `i`), `wholeWord` with Unicode word boundaries, optional `ignoreDiacritics` (`cafe` matches `café`), `limit`.
- 🎯 Two highlight names: all matches (`hk-matches`) and the active match (`hk-matches-active`), with priorities.
- 🔁 `next()` / `previous()` navigation with wrap-around, `activate(index)`, `activateAt(node, offset)`.
- 👀 Optional `MutationObserver` keeps results up to date when the content changes.
- 🧯 Safe when the API is missing (older browsers, SSR): matches are still computed, painting is a no-op.
- ⚛️ React 19 hook `useTextHighlight(ref, query)` built on `useSyncExternalStore`, SSR-safe. React is an optional peer dependency.

## Installation

The package is not published to npm. Install it from GitHub:

```bash
npm install github:yilmazmurad/highlightkit
# or
npm install git+https://github.com/yilmazmurad/highlightkit.git
```

The `prepare` script builds `dist/` on install, so no extra build step is needed. Requires Node.js >= 20 for development; in the browser it targets engines that support the CSS Custom Highlight API (Chrome/Edge 105+, Safari 17.2+, Firefox 140+).

## Usage

### Vanilla TypeScript

```ts
import { createHighlighter } from "highlightkit";

const article = document.querySelector("article")!;
const finder = createHighlighter(article, { activateFirst: true, scrollIntoView: true });

finder.search("highlight");
console.log(finder.getSnapshot().count); // number of matches

finder.next();     // activate the next match (wraps around)
finder.previous(); // activate the previous match

finder.subscribe((snapshot) => {
  status.textContent = `${snapshot.activeIndex + 1} / ${snapshot.count}`;
});

finder.clear(); // or finder.destroy() when done
```

Style the highlights in CSS:

```css
::highlight(hk-matches) {
  background-color: #ffe58a;
  color: #000;
}

::highlight(hk-matches-active) {
  background-color: #ff9632;
}
```

One-shot highlighting:

```ts
import { highlightText } from "highlightkit";

const remove = highlightText(document.body, /TODO|FIXME/g, { name: "todo" });
// later
remove();
```

Search options:

| Option | Default | Description |
| --- | --- | --- |
| `caseSensitive` | `false` | Literal matching is case-insensitive unless set. |
| `wholeWord` | `false` | Only match whole words (Unicode-aware). |
| `ignoreDiacritics` | `false` | `cafe` also matches `café`. |
| `regex` | `false` | Treat a string query as a regular expression source. |
| `limit` | unlimited | Maximum number of matches. |
| `skipHidden` | `true` | Skip hidden subtrees. |
| `filter` | – | `(element) => boolean`; return `false` to skip a subtree. |
| `observe` | `true` | Re-run the search when the DOM changes. |
| `activateFirst` | `false` | Activate the first match after each search. |
| `scrollIntoView` | `false` | Scroll the active match into view. |
| `name` / `activeName` | `hk-matches` / `hk-matches-active` | Highlight names used in `::highlight()`. |

Invalid regular expressions throw `InvalidQueryError`.

### React 19

```tsx
import { useRef, useState } from "react";
import { useHighlightSupport, useTextHighlight } from "highlightkit/react";

export function ArticleSearch() {
  const ref = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const { count, activeIndex, next, previous, supported } = useTextHighlight(ref, query, {
    name: "search",
  });

  return (
    <>
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find…" />
      <span>{count ? `${activeIndex + 1} / ${count}` : "0 / 0"}</span>
      <button onClick={previous} disabled={!count}>↑</button>
      <button onClick={next} disabled={!count}>↓</button>
      {!supported && <small>Highlights are not supported in this browser.</small>}
      <article ref={ref}>
        <p>Search terms are highlighted without touching the DOM React renders.</p>
      </article>
    </>
  );
}
```

`useTextHighlight` accepts a ref object or the element itself (handy with callback refs stored in state). Pass `enabled: false` to pause highlighting. `useHighlightSupport()` returns `false` during SSR and hydration.

### Lower-level building blocks

- `buildTextMap(root, options)`: flattened text plus the text-node segments it came from.
- `rangeFromOffsets(map, start, end)`, `locate(map, index)`, `offsetFromPoint(map, node, offset)`: convert between string offsets and DOM positions.
- `findMatches(text, query, options)`: pure string matching with the options above.
- `HighlightRegistryClient`: safe wrapper over `CSS.highlights` that only removes highlights it registered.
- `isHighlightSupported()`: feature detection, SSR-safe.

## Browser support

The CSS Custom Highlight API is Baseline since 2025. Where it is missing, highlightkit still finds matches and reports `supported: false`, so you can show counts or fall back to another rendering.

## Development

```bash
npm install
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest run
npm run coverage    # vitest with coverage thresholds
npm run build       # emit dist/ with type declarations
```

## License

[MIT](LICENSE) © 2026 Murat Yılmaz
