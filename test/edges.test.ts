import { afterEach, describe, expect, it } from "vitest";
import { Highlighter } from "../src/highlighter.js";
import { findMatches } from "../src/search.js";

import { flushMicrotasks, installFakeHighlights, mount, uninstallFakeHighlights } from "./fake.js";

describe("additional edge cases", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    uninstallFakeHighlights();
  });

  it("handles astral characters and trailing combining marks", () => {
    expect(findMatches("😀😀", /(?:)/u)).toEqual([]);
    const text = "e\u0301 x";
    const m = findMatches(text, "e", { ignoreDiacritics: true });
    expect(m).toEqual([{ start: 0, end: 2 }]);
    expect(findMatches("😀", "😀", { wholeWord: true })).toHaveLength(1);
  });

  it("keeps an active index of -1 across refreshes and survives missing scrollIntoView", async () => {
    const root = mount("<p>a a</p>");
    const h = new Highlighter(root, { scrollIntoView: true });
    h.search("a");
    h.refresh();
    expect(h.activeIndex).toBe(-1);
    expect(h.activate(0)!.index).toBe(0);
    const p = root.querySelector("p")!;
    p.append(" a");
    await flushMicrotasks();
    expect(h.activeIndex).toBe(0);
    h.destroy();
  });

  it("tolerates environments without MutationObserver", () => {
    const root = mount("<p>a</p>");
    const h = new Highlighter(root, { env: {} });
    const original = globalThis.MutationObserver;
    // @ts-expect-error -- intentionally removed
    delete globalThis.MutationObserver;
    try {
      expect(h.search("a").count).toBe(1);
    } finally {
      globalThis.MutationObserver = original;
    }
  });
});

describe("regex and environment branches", () => {
  it("skips empty matches that start at the end of the text", () => {
    expect(findMatches("ab", /(?:)/)).toEqual([]);
    expect(findMatches("ab", /$/)).toEqual([]);
  });

  it("treats an explicit undefined environment as unsupported", async () => {
    const { getHighlightRegistry } = await import("../src/support.js");
    const env = installFakeHighlights();
    Object.defineProperty(globalThis, "CSS", { value: undefined, configurable: true });
    expect(getHighlightRegistry()).toBeUndefined();
    void env;
    uninstallFakeHighlights();
  });

  it("keeps the active occurrence when text is appended after it", async () => {
    const root = mount("<p>x y x</p>");
    const h = new Highlighter(root);
    h.search("x");
    h.activate(1);
    root.querySelector("p")!.append(" x");
    await flushMicrotasks();
    expect(h.matches).toHaveLength(3);
    expect(h.activeIndex).toBe(1);
    h.destroy();
  });
});
