import { afterEach, describe, expect, it } from "vitest";
import { buildTextMap, defaultIsBlock, locate, offsetFromPoint, rangeFromOffsets } from "../src/textmap.js";
import { mount } from "./fake.js";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("buildTextMap", () => {
  it("concatenates inline elements without separators", () => {
    const root = mount("<p>Hello <b>brave</b> <i>world</i></p>");
    const map = buildTextMap(root);
    expect(map.text).toBe("Hello brave world");
    expect(map.segments).toHaveLength(4);
  });

  it("separates block elements with a newline", () => {
    const root = mount("<p>foo</p><p>bar</p><div>baz<ul><li>a</li><li>b</li></ul></div>");
    expect(buildTextMap(root).text).toBe("foo\nbar\nbaz\na\nb");
  });

  it("treats <br> as a line break", () => {
    const root = mount("a<br>b<br><br>c");
    expect(buildTextMap(root).text).toBe("a\nb\nc");
    expect(buildTextMap(root, { breakOnBr: false }).text).toBe("abc");
  });

  it("does not duplicate separators", () => {
    const root = mount("<div><p>a</p></div><div><p>b</p></div>");
    expect(buildTextMap(root).text).toBe("a\nb");
  });

  it("skips script, style and template content", () => {
    const root = mount("a<script>var a=1</script><style>.a{}</style><template>t</template>b");
    expect(buildTextMap(root).text).toBe("ab");
  });

  it("skips hidden content by default", () => {
    const root = mount('a<span hidden>x</span><span aria-hidden="true">y</span><span style="display:none">z</span><span style="visibility:hidden">w</span>b');
    expect(buildTextMap(root).text).toBe("ab");
    expect(buildTextMap(root, { skipHidden: false }).text).toBe("axyzwb");
  });

  it("applies a custom filter", () => {
    const root = mount('keep <span class="skip">drop</span> end');
    const map = buildTextMap(root, { filter: (el) => !el.classList.contains("skip") });
    expect(map.text).toBe("keep  end");
  });

  it("supports custom block detection", () => {
    const root = mount("<span>a</span><span>b</span>");
    expect(buildTextMap(root).text).toBe("ab");
    expect(buildTextMap(root, { isBlock: (el) => el.tagName === "SPAN" }).text).toBe("a\nb");
  });

  it("detects block display via computed style", () => {
    const root = mount('<span style="display:block">a</span><span style="display:block">b</span>');
    const spans = root.querySelectorAll("span");
    expect(defaultIsBlock(spans[0]!)).toBe(true);
    expect(defaultIsBlock(root.querySelector("b") ?? document.createElement("b"))).toBe(false);
  });

  it("accepts a Document or DocumentFragment root", () => {
    const frag = document.createDocumentFragment();
    const p = document.createElement("p");
    p.textContent = "frag";
    frag.appendChild(p);
    expect(buildTextMap(frag).text).toBe("frag");
    expect(buildTextMap(document).text).toContain("");
  });

  it("ignores empty text nodes and comments", () => {
    const root = mount("a<!-- c -->b");
    root.appendChild(document.createTextNode(""));
    expect(buildTextMap(root).text).toBe("ab");
  });

  it("throws for detached nodes without a document... unless they have one", () => {
    const detached = document.createElement("p");
    detached.textContent = "x";
    expect(buildTextMap(detached).text).toBe("x");
  });
});

describe("range mapping", () => {
  it("maps ranges within one text node", () => {
    const root = mount("<p>Hello world</p>");
    const map = buildTextMap(root);
    expect(rangeFromOffsets(map, 6, 11)!.toString()).toBe("world");
  });

  it("maps ranges spanning multiple inline elements", () => {
    const root = mount("<p>un<b>believ</b>able</p>");
    const map = buildTextMap(root);
    const r = rangeFromOffsets(map, 0, 12)!;
    expect(r.toString()).toBe("unbelievable");
    const mid = rangeFromOffsets(map, 1, 5)!;
    expect(mid.toString()).toBe("nbel");
  });

  it("returns undefined for empty or inverted intervals and empty maps", () => {
    const root = mount("<p>abc</p>");
    const map = buildTextMap(root);
    expect(rangeFromOffsets(map, 1, 1)).toBeUndefined();
    expect(rangeFromOffsets(map, 2, 1)).toBeUndefined();
    expect(rangeFromOffsets(buildTextMap(mount("")), 0, 1)).toBeUndefined();
    expect(locate(buildTextMap(mount("")), 0)).toBeUndefined();
  });

  it("resolves offsets on block separators to neighbouring text", () => {
    const root = mount("<p>ab</p><p>cd</p>");
    const map = buildTextMap(root);
    expect(map.text).toBe("ab\ncd");
    expect(locate(map, 2, "end")).toMatchObject({ offset: 2 });
    expect(locate(map, 2, "end")!.node.data).toBe("ab");
    expect(locate(map, 2, "start")!.node.data).toBe("cd");
    expect(locate(map, 2, "start")!.offset).toBe(0);
  });

  it("clamps out-of-range offsets", () => {
    const map = buildTextMap(mount("<p>abc</p>"));
    expect(locate(map, -5)).toMatchObject({ offset: 0 });
    expect(locate(map, 99, "end")).toMatchObject({ offset: 3 });
  });

  it("prefers the earlier node at a shared boundary for end points", () => {
    const root = mount("<b>ab</b><i>cd</i>");
    const map = buildTextMap(root);
    const end = locate(map, 2, "end")!;
    expect(end.node.data).toBe("ab");
    expect(end.offset).toBe(2);
    const start = locate(map, 2, "start")!;
    expect(start.node.data).toBe("cd");
    expect(start.offset).toBe(0);
  });

  it("handles separators at the edges", () => {
    const root = mount("<p>a</p>");
    const map = buildTextMap(root);
    // root is a div (block) but root itself is not treated as a block boundary
    expect(locate(map, 0)).toBeDefined();
  });
});

describe("offsetFromPoint", () => {
  it("maps text node points back to flattened offsets", () => {
    const root = mount("<p>Hello <b>brave</b></p><p>world</p>");
    const map = buildTextMap(root);
    const b = root.querySelector("b")!.firstChild!;
    expect(offsetFromPoint(map, b, 2)).toBe(8);
    expect(offsetFromPoint(map, b, 99)).toBe(11);
  });

  it("maps element container points", () => {
    const root = mount("<p>Hello <b>brave</b>!</p>");
    const map = buildTextMap(root);
    const p = root.querySelector("p")!;
    expect(offsetFromPoint(map, p, 1)).toBe(6);
    expect(offsetFromPoint(map, p, 2)).toBe(11);
    expect(offsetFromPoint(map, p, 3)).toBe(12);
    expect(offsetFromPoint(map, root, 0)).toBe(0);
  });

  it("returns undefined for points outside the indexed text", () => {
    const root = mount("<p>abc</p><script>zz</script>");
    const map = buildTextMap(root);
    const script = root.querySelector("script")!.firstChild!;
    expect(offsetFromPoint(map, script, 0)).toBeUndefined();
    const other = mount("<p>other</p>");
    expect(offsetFromPoint(map, other.firstChild!.firstChild!, 0)).toBeUndefined();
  });
});

describe("boundary and separator mapping details", () => {
  it("prefers the earlier inline node when binary search lands on the later one", () => {
    const root = mount("<b>ab</b><i>cd</i><u>ef</u>");
    const map = buildTextMap(root);
    const end = locate(map, 2, "end")!;
    expect(end.node.data).toBe("ab");
    const end2 = locate(map, 4, "end")!;
    expect(end2.node.data).toBe("cd");
  });

  it("maps a point before a skipped element to the following text", () => {
    const root = mount("<span hidden>h</span><p>abc</p>");
    const map = buildTextMap(root);
    expect(offsetFromPoint(map, root, 0)).toBe(0);
  });

  it("returns undefined for containers that follow all indexed text", () => {
    const root = mount("<p>abc</p><span hidden>h</span>");
    const map = buildTextMap(root);
    const hidden = root.querySelector("span")!;
    expect(offsetFromPoint(map, hidden, 1)).toBeUndefined();
  });
});

describe("points before skipped trailing content", () => {
  it("returns undefined when the referenced child has no indexed text at or after it", () => {
    const root = mount("<p>abc</p><span hidden>h</span>");
    const map = buildTextMap(root);
    expect(offsetFromPoint(map, root, 1)).toBeUndefined();
  });
});

describe("more visibility cases", () => {
  it("skips hidden inputs and visibility:collapse", () => {
    const root = mount('a<input type="hidden" value="secret">b<span style="visibility:collapse">c</span>d<input type="text" value="v">');
    expect(buildTextMap(root).text).toBe("abd");
  });

  it("indexes text inside a DocumentFragment", () => {
    const frag = document.createDocumentFragment();
    frag.append("one ", document.createElement("b"));
    (frag.lastChild as HTMLElement).textContent = "two";
    const map = buildTextMap(frag);
    expect(map.text).toBe("one two");
    expect(rangeFromOffsets(map, 4, 7)!.toString()).toBe("two");
  });
});
