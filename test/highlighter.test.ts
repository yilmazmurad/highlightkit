import { afterEach, describe, expect, it, vi } from "vitest";
import { Highlighter, createHighlighter, highlightText } from "../src/highlighter.js";
import { HighlightRegistryClient } from "../src/registry.js";
import { flushMicrotasks, highlightedTexts, installFakeHighlights, mount, uninstallFakeHighlights, type FakeEnv } from "./fake.js";

let env: FakeEnv;
afterEach(() => {
  document.body.innerHTML = "";
  uninstallFakeHighlights();
});

describe("support detection", () => {
  it("reports unsupported without CSS.highlights", async () => {
    uninstallFakeHighlights();
    const { isHighlightSupported } = await import("../src/support.js");
    expect(isHighlightSupported()).toBe(false);
    expect(isHighlightSupported(undefined)).toBe(false);
    expect(isHighlightSupported({})).toBe(false);
    expect(isHighlightSupported({ CSS: {} })).toBe(false);
  });

  it("reports supported with a fake registry", async () => {
    env = installFakeHighlights();
    const { isHighlightSupported, getHighlightRegistry, getHighlightConstructor } = await import("../src/support.js");
    expect(isHighlightSupported()).toBe(true);
    expect(getHighlightRegistry()).toBe(env.CSS.highlights);
    expect(getHighlightConstructor()).toBe(env.Highlight);
    uninstallFakeHighlights();
    expect(getHighlightRegistry()).toBeUndefined();
    expect(getHighlightConstructor()).toBeUndefined();
  });
});

describe("HighlightRegistryClient", () => {
  it("is a no-op when unsupported", () => {
    uninstallFakeHighlights();
    const c = new HighlightRegistryClient();
    expect(c.supported).toBe(false);
    expect(c.set("x", [])).toBe(false);
    expect(c.delete("x")).toBe(false);
    c.clear();
    expect(c.names).toEqual([]);
  });

  it("registers highlights with priority and type, and only deletes its own", () => {
    env = installFakeHighlights();
    const foreign = new env.Highlight();
    env.CSS.highlights.set("foreign", foreign as unknown as Highlight);
    const c = new HighlightRegistryClient({ env: env as never });
    const r = document.createRange();
    expect(c.set("mine", [r], { priority: 5, type: "highlight" })).toBe(true);
    const h = env.CSS.highlights.get("mine")!;
    expect(h.priority).toBe(5);
    expect(h.size).toBe(1);
    expect(c.has("mine")).toBe(true);
    expect(c.names).toEqual(["mine"]);
    expect(c.delete("foreign")).toBe(false);
    expect(env.CSS.highlights.has("foreign")).toBe(true);
    expect(c.delete("mine")).toBe(true);
    expect(c.delete("mine")).toBe(false);
    c.set("a", []);
    c.set("b", []);
    c.dispose();
    expect([...env.CSS.highlights.keys()]).toEqual(["foreign"]);
  });

  it("uses globalThis by default", () => {
    env = installFakeHighlights();
    const c = new HighlightRegistryClient();
    expect(c.supported).toBe(true);
    c.set("g", []);
    expect(env.CSS.highlights.has("g")).toBe(true);
  });
});

describe("Highlighter", () => {
  it("highlights matches across elements without modifying the DOM", () => {
    env = installFakeHighlights();
    const root = mount("<p>The <b>quick</b> brown fox jumps over the lazy fox.</p>");
    const before = root.innerHTML;
    const h = createHighlighter(root);
    const snap = h.search("fox");
    expect(snap.count).toBe(2);
    expect(highlightedTexts(env, "hk-matches")).toEqual(["fox", "fox"]);
    expect(root.innerHTML).toBe(before);
    expect(snap.supported).toBe(true);
    expect(snap.activeIndex).toBe(-1);
    expect(h.supported).toBe(true);
  });

  it("matches text split across inline elements", () => {
    env = installFakeHighlights();
    const root = mount("<p>un<b>believ</b>able!</p>");
    const h = new Highlighter(root);
    h.search("believa");
    expect(highlightedTexts(env, "hk-matches")).toEqual(["believa"]);
    h.search("unbelievable");
    expect(h.matches[0]!.range.toString()).toBe("unbelievable");
  });

  it("does not match across block boundaries", () => {
    env = installFakeHighlights();
    const root = mount("<p>foo</p><p>bar</p>");
    const h = new Highlighter(root);
    expect(h.search("foobar").count).toBe(0);
    expect(h.getText()).toBe("foo\nbar");
  });

  it("navigates matches with wrap-around", () => {
    env = installFakeHighlights();
    const root = mount("<p>a x a x a</p>");
    const h = new Highlighter(root);
    h.search("a");
    expect(h.next()!.index).toBe(0);
    expect(h.activeIndex).toBe(1 - 1);
    expect(highlightedTexts(env, "hk-matches-active")).toHaveLength(1);
    h.next();
    expect(h.next()!.index).toBe(2);
    expect(h.next()!.index).toBe(0);
    expect(h.previous()!.index).toBe(2);
    expect(h.previous()!.index).toBe(1);
    expect(h.activate(7)).toBeNull();
    expect(h.activeIndex).toBe(-1);
    expect(env.CSS.highlights.has("hk-matches-active")).toBe(false);
    expect(h.previous()!.index).toBe(2);
  });

  it("returns null from next/previous when there are no matches", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>abc</p>"));
    h.search("zzz");
    expect(h.next()).toBeNull();
    expect(h.previous()).toBeNull();
    expect(env.CSS.highlights.size).toBe(0);
  });

  it("supports custom names and priorities", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>aa</p>"), { name: "find", activeName: "current", priority: 2, activePriority: 9, semanticType: false });
    h.search("a");
    h.activate(0);
    expect(env.CSS.highlights.get("find")!.priority).toBe(2);
    expect(env.CSS.highlights.get("current")!.priority).toBe(9);
    expect(() => new Highlighter(document.body, { name: "x", activeName: "x" })).toThrow(TypeError);
  });

  it("clears on empty query, null and clear()", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>abc abc</p>"));
    h.search("abc");
    expect(env.CSS.highlights.size).toBe(1);
    h.search("");
    expect(env.CSS.highlights.size).toBe(0);
    expect(h.query).toBeNull();
    h.search("abc");
    h.search(null);
    expect(h.getSnapshot().count).toBe(0);
    h.search("abc");
    h.clear();
    expect(env.CSS.highlights.size).toBe(0);
    expect(h.matches).toEqual([]);
  });

  it("still computes matches when the API is unsupported", () => {
    uninstallFakeHighlights();
    const h = new Highlighter(mount("<p>abc abc</p>"));
    const s = h.search("abc");
    expect(s.count).toBe(2);
    expect(s.supported).toBe(false);
  });

  it("accepts regex queries and search option overrides", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>Cat cats CAT</p>"));
    expect(h.search(/cat/).count).toBe(1);
    expect(h.search(/cat/i).count).toBe(3);
    expect(h.search("cat", { wholeWord: true, caseSensitive: true }).count).toBe(0);
    expect(h.search("Cat", { wholeWord: true, caseSensitive: false }).count).toBe(2);
    expect(h.search("c\\w+", { regex: true, wholeWord: false }).count).toBe(3);
  });

  it("activates first match automatically when configured", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>a a</p>"), { activateFirst: true });
    expect(h.search("a").activeIndex).toBe(0);
    expect(h.getSnapshot().activeMatch!.index).toBe(0);
  });

  it("scrolls the active match into view when configured", () => {
    env = installFakeHighlights();
    const root = mount("<p>a <span>a</span></p>");
    const span = root.querySelector("span")!;
    const spy = vi.fn();
    (span as unknown as { scrollIntoView: unknown }).scrollIntoView = spy;
    const h = new Highlighter(root, { scrollIntoView: { block: "nearest" } });
    h.search("a");
    h.activate(1);
    expect(spy).toHaveBeenCalledWith({ block: "nearest" });
    const p = root.querySelector("p")!;
    const spy2 = vi.fn();
    (p as unknown as { scrollIntoView: unknown }).scrollIntoView = spy2;
    h.activate(0);
    expect(spy2).toHaveBeenCalledWith({ block: "nearest" });
  });

  it("re-runs the search when the DOM changes", async () => {
    env = installFakeHighlights();
    const root = mount("<p>one two</p>");
    const h = new Highlighter(root);
    h.search("two");
    expect(h.matches).toHaveLength(1);
    root.querySelector("p")!.append(" two two");
    await flushMicrotasks();
    expect(h.matches).toHaveLength(3);
    expect(highlightedTexts(env, "hk-matches")).toHaveLength(3);
    root.querySelector("p")!.firstChild!.textContent = "one";
    await flushMicrotasks();
    expect(h.matches).toHaveLength(2);
  });

  it("keeps the active match after DOM updates when possible", async () => {
    env = installFakeHighlights();
    const root = mount("<p>x y x y x</p>");
    const h = new Highlighter(root);
    h.search("x");
    h.activate(2);
    root.querySelector("p")!.prepend("x ");
    await flushMicrotasks();
    expect(h.matches).toHaveLength(4);
    // The active occurrence moved, so the index is kept (clamped) rather than the position.
    expect(h.activeIndex).toBe(2);
    root.querySelector("p")!.textContent = "x";
    await flushMicrotasks();
    expect(h.activeIndex).toBe(0);
  });

  it("does not observe when observe is false", async () => {
    env = installFakeHighlights();
    const root = mount("<p>a</p>");
    const h = new Highlighter(root, { observe: false });
    h.search("a");
    root.querySelector("p")!.append(" a");
    await flushMicrotasks();
    expect(h.matches).toHaveLength(1);
    h.refresh();
    expect(h.matches).toHaveLength(2);
  });

  it("notifies subscribers and keeps snapshots stable", () => {
    env = installFakeHighlights();
    const h = new Highlighter(mount("<p>a b a</p>"));
    const listener = vi.fn();
    const unsub = h.subscribe(listener);
    const s0 = h.getSnapshot();
    expect(h.getSnapshot()).toBe(s0);
    h.search("a");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(h.getSnapshot()).not.toBe(s0);
    unsub();
    h.search("b");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(h.getServerSnapshot().count).toBe(0);
  });

  it("activates the match at a DOM point", () => {
    env = installFakeHighlights();
    const root = mount("<p>go stop go</p>");
    const h = new Highlighter(root);
    h.search("go");
    const text = root.querySelector("p")!.firstChild!;
    expect(h.activateAt(text, 9)!.index).toBe(1);
    expect(h.activateAt(text, 4)).toBeNull();
    const outside = mount("<p>zz</p>");
    expect(h.activateAt(outside.firstChild!.firstChild!, 0)).toBeNull();
  });

  it("destroys cleanly and rejects further use", async () => {
    env = installFakeHighlights();
    const root = mount("<p>a a</p>");
    const h = new Highlighter(root);
    h.search("a");
    h.destroy();
    h.destroy();
    expect(h.destroyed).toBe(true);
    expect(env.CSS.highlights.size).toBe(0);
    expect(() => h.search("a")).toThrow(/destroyed/);
    root.querySelector("p")!.append(" a");
    await flushMicrotasks();
    expect(env.CSS.highlights.size).toBe(0);
  });

  it("shares a registry client without disposing others' highlights", () => {
    env = installFakeHighlights();
    const registry = new HighlightRegistryClient();
    const root = mount("<p>a b</p>");
    const a = new Highlighter(root, { name: "ha", registry });
    const b = new Highlighter(root, { name: "hb", registry });
    a.search("a");
    b.search("b");
    a.destroy();
    expect(env.CSS.highlights.has("hb")).toBe(true);
    b.destroy();
    registry.dispose();
    expect(env.CSS.highlights.size).toBe(0);
  });

  it("works with a Document root", () => {
    env = installFakeHighlights();
    mount("<p>doc root doc</p>");
    const h = new Highlighter(document);
    expect(h.search("doc").count).toBe(2);
  });

  it("highlightText registers and cleans up", () => {
    env = installFakeHighlights();
    const root = mount("<p>hi hi</p>");
    const stop = highlightText(root, "hi");
    expect(highlightedTexts(env, "hk-matches")).toEqual(["hi", "hi"]);
    stop();
    expect(env.CSS.highlights.size).toBe(0);
  });
});
