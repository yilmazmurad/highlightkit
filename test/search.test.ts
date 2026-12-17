import { describe, expect, it } from "vitest";
import { InvalidQueryError, escapeRegExp, findMatches, fold } from "../src/search.js";

const texts = (text: string, q: string | RegExp, o = {}) => findMatches(text, q, o).map((m) => text.slice(m.start, m.end));

describe("findMatches – literal", () => {
  it("finds all non-overlapping occurrences", () => {
    expect(findMatches("abcabcabc", "abc")).toEqual([
      { start: 0, end: 3 },
      { start: 3, end: 6 },
      { start: 6, end: 9 },
    ]);
    expect(findMatches("aaaa", "aa")).toHaveLength(2);
  });

  it("is case-insensitive by default and case-sensitive on request", () => {
    expect(texts("Hello hello HELLO", "hello")).toEqual(["Hello", "hello", "HELLO"]);
    expect(texts("Hello hello HELLO", "hello", { caseSensitive: true })).toEqual(["hello"]);
  });

  it("returns nothing for empty query, empty text or non-positive limit", () => {
    expect(findMatches("abc", "")).toEqual([]);
    expect(findMatches("", "a")).toEqual([]);
    expect(findMatches("abc", "a", { limit: 0 })).toEqual([]);
  });

  it("respects limit", () => {
    expect(findMatches("a a a a", "a", { limit: 2 })).toHaveLength(2);
  });

  it("treats regex metacharacters literally", () => {
    expect(texts("a.b axb a.b", "a.b")).toEqual(["a.b", "a.b"]);
    expect(texts("price (net)", "(net)")).toEqual(["(net)"]);
  });

  it("supports whole words with Unicode boundaries", () => {
    expect(texts("cat cats concat cat.", "cat", { wholeWord: true })).toEqual(["cat", "cat"]);
    expect(texts("ağaç ağaçlar", "ağaç", { wholeWord: true })).toEqual(["ağaç"]);
    expect(texts("foo_bar foo", "foo", { wholeWord: true })).toEqual(["foo"]);
    expect(texts("x1 x", "x", { wholeWord: true })).toEqual(["x"]);
  });

  it("maps offsets correctly when case folding changes length (İ)", () => {
    const text = "İstanbul ve istanbul";
    const m = findMatches(text, "istanbul");
    expect(m).toHaveLength(2);
    expect(m.map((x) => text.slice(x.start, x.end))).toEqual(["İstanbul", "istanbul"]);
    expect(m[0]).toEqual({ start: 0, end: 8 });
  });

  it("ignores diacritics when asked", () => {
    const text = "café cafe CAFÉ İstanbul";
    expect(texts(text, "cafe")).toEqual(["cafe"]);
    expect(texts(text, "cafe", { ignoreDiacritics: true })).toEqual(["café", "cafe", "CAFÉ"]);
    expect(texts(text, "istanbul", { ignoreDiacritics: true })).toEqual(["İstanbul"]);
  });

  it("handles decomposed diacritics in the text", () => {
    const text = "cafe\u0301 noir";
    const m = findMatches(text, "cafe", { ignoreDiacritics: true });
    expect(m).toHaveLength(1);
    expect(text.slice(m[0]!.start, m[0]!.end)).toBe("cafe\u0301");
  });

  it("does not match inside a folded expansion", () => {
    // "i̇" is the lowercase of İ; searching for the combining dot alone should not split it oddly
    expect(findMatches("İ", "\u0307")).toEqual([]);
  });

  it("handles astral characters", () => {
    const text = "😀 Smile 😀";
    expect(findMatches(text, "😀")).toEqual([
      { start: 0, end: 2 },
      { start: 9, end: 11 },
    ]);
    expect(texts(text, "smile")).toEqual(["Smile"]);
  });
});

describe("findMatches – regex", () => {
  it("accepts RegExp queries and honours their flags", () => {
    expect(texts("a1 b2 C3", /[a-z]\d/)).toEqual(["a1", "b2"]);
    expect(texts("a1 b2 C3", /[a-z]\d/i)).toEqual(["a1", "b2", "C3"]);
  });

  it("treats string queries as regex sources when regex: true", () => {
    expect(texts("v1 v22 x", "v\\d+", { regex: true })).toEqual(["v1", "v22"]);
    expect(texts("AB ab", "ab", { regex: true, caseSensitive: true })).toEqual(["ab"]);
    expect(texts("AB ab", "ab", { regex: true, regexFlags: "" })).toEqual(["AB", "ab"]);
  });

  it("skips zero-length matches without looping", () => {
    expect(texts("abc", /x*/g)).toEqual([]);
    expect(texts("abc", /b*/g)).toEqual(["b"]);
    expect(texts("😀a", /(?:)/gu)).toEqual([]);
  });

  it("respects limit for regex", () => {
    expect(findMatches("1 2 3 4", /\d/, { limit: 3 })).toHaveLength(3);
  });

  it("throws InvalidQueryError for invalid patterns", () => {
    expect(() => findMatches("abc", "(", { regex: true })).toThrow(InvalidQueryError);
    try {
      findMatches("abc", "[", { regex: true });
    } catch (e) {
      expect((e as Error).name).toBe("InvalidQueryError");
    }
  });

  it("works with sticky/global regexes passed repeatedly", () => {
    const re = /a/g;
    expect(findMatches("aaa", re)).toHaveLength(3);
    expect(findMatches("aaa", re)).toHaveLength(3);
  });
});

describe("helpers", () => {
  it("escapeRegExp escapes special characters", () => {
    expect(escapeRegExp("a.b*c?")).toBe("a\\.b\\*c\\?");
    expect(new RegExp(escapeRegExp("[x]")).test("[x]")).toBe(true);
  });

  it("fold keeps an identity map without folding", () => {
    expect(fold("abc", true, false)).toEqual({ text: "abc", map: [0, 1, 2, 3] });
  });

  it("folds İ to plain i and keeps diacritics otherwise", () => {
    expect(fold("İx", false, false)).toEqual({ text: "ix", map: [0, 1, 2] });
    expect(fold("É", false, false).text).toBe("é");
    expect(fold("É", false, true).text).toBe("e");
  });

});
