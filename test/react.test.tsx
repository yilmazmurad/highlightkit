import { act, cleanup, render, screen } from "@testing-library/react";
import { StrictMode, useRef, useState } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { useHighlightSupport, useTextHighlight, type UseTextHighlightResult } from "../src/react.js";
import { flushMicrotasks, highlightedTexts, installFakeHighlights, uninstallFakeHighlights, type FakeEnv } from "./fake.js";

let env: FakeEnv;
let api: UseTextHighlightResult;

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  uninstallFakeHighlights();
});

function Finder(props: { query: string; enabled?: boolean; tick?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  api = useTextHighlight(ref, props.query, { enabled: props.enabled, name: "r-matches" });
  return (
    <div ref={ref} data-testid="root">
      <p>
        Alpha beta <b>alpha</b> gamma alpha {props.tick ?? ""}
      </p>
    </div>
  );
}

describe("useTextHighlight", () => {
  it("highlights matches inside a ref and exposes counts", async () => {
    env = installFakeHighlights();
    render(
      <StrictMode>
        <Finder query="alpha" />
      </StrictMode>,
    );
    expect(api.count).toBe(3);
    expect(api.supported).toBe(true);
    expect(highlightedTexts(env, "r-matches")).toEqual(["Alpha", "alpha", "alpha"]);
    expect(screen.getByTestId("root").querySelectorAll("mark")).toHaveLength(0);
  });

  it("navigates with next/previous/activate", () => {
    env = installFakeHighlights();
    const { rerender } = render(<Finder query="alpha" />);
    act(() => api.next());
    expect(api.activeIndex).toBe(0);
    rerender(<Finder query="alpha" />);
    act(() => api.next());
    expect(api.activeIndex).toBe(1);
    expect(api.activeMatch?.text).toBe("alpha");
    act(() => api.previous());
    expect(api.activeIndex).toBe(0);
    act(() => api.activate(2));
    expect(api.activeIndex).toBe(2);
    expect(highlightedTexts(env, "r-matches-active")).toHaveLength(1);
  });

  it("updates when the query changes and clears when disabled or empty", () => {
    env = installFakeHighlights();
    const { rerender } = render(<Finder query="alpha" />);
    rerender(<Finder query="a" />);
    expect(api.count).toBe(9);
    rerender(<Finder query="a" enabled={false} />);
    expect(api.count).toBe(0);
    expect(env.CSS.highlights.size).toBe(0);
    rerender(<Finder query="" />);
    expect(api.count).toBe(0);
  });

  it("refreshes after content changes", async () => {
    env = installFakeHighlights();
    const { rerender } = render(<Finder query="beta" />);
    expect(api.count).toBe(1);
    rerender(<Finder query="beta" tick={0} />);
    const root = screen.getByTestId("root");
    root.querySelector("p")!.append(" beta");
    await act(async () => {
      await flushMicrotasks();
    });
    expect(api.count).toBe(2);
    act(() => api.refresh());
    expect(api.count).toBe(2);
  });

  it("accepts an element instead of a ref, including late availability", () => {
    env = installFakeHighlights();
    function Late() {
      const [el, setEl] = useState<HTMLDivElement | null>(null);
      api = useTextHighlight(el, "x");
      return (
        <div ref={setEl}>
          x y x
        </div>
      );
    }
    render(<Late />);
    expect(api.count).toBe(2);
    expect(api.highlighter).not.toBeNull();
  });

  it("handles null roots", () => {
    env = installFakeHighlights();
    function None() {
      api = useTextHighlight(null, "x");
      return null;
    }
    render(<None />);
    expect(api.count).toBe(0);
    expect(api.highlighter).toBeNull();
    act(() => {
      api.next();
      api.previous();
      api.activate(0);
      api.refresh();
    });
  });

  it("removes highlights on unmount", () => {
    env = installFakeHighlights();
    const { unmount } = render(<Finder query="alpha" />);
    expect(env.CSS.highlights.size).toBe(1);
    unmount();
    expect(env.CSS.highlights.size).toBe(0);
  });

  it("does not recreate the highlighter for equivalent inline options", () => {
    env = installFakeHighlights();
    function Inline({ n }: { n: number }) {
      const ref = useRef<HTMLDivElement>(null);
      api = useTextHighlight(ref, "q", { caseSensitive: false, scrollIntoView: { block: "center" } });
      return <div ref={ref}>q {n}</div>;
    }
    const { rerender } = render(<Inline n={1} />);
    const first = api.highlighter;
    rerender(<Inline n={2} />);
    expect(api.highlighter).toBe(first);
  });

  it("supports function and regexp options in the stability key", () => {
    env = installFakeHighlights();
    function WithFn() {
      const ref = useRef<HTMLDivElement>(null);
      api = useTextHighlight(ref, /al.ha/, { filter: () => true, registry: undefined });
      return <div ref={ref}>alpha</div>;
    }
    render(<WithFn />);
    expect(api.count).toBe(1);
  });

  it("reports unsupported API without failing", () => {
    uninstallFakeHighlights();
    render(<Finder query="alpha" />);
    expect(api.count).toBe(3);
    expect(api.supported).toBe(false);
  });

  it("renders on the server without accessing the DOM APIs", () => {
    env = installFakeHighlights();
    function Server() {
      const ref = useRef<HTMLDivElement>(null);
      const r = useTextHighlight(ref, "alpha");
      const s = useHighlightSupport();
      return (
        <div ref={ref}>
          {r.count}-{String(s)}-alpha
        </div>
      );
    }
    const html = renderToString(<Server />);
    expect(html).toContain("0<!-- -->-<!-- -->false<!-- -->-alpha");
  });
});

describe("useHighlightSupport", () => {
  it("returns support status on the client", () => {
    env = installFakeHighlights();
    function S() {
      return <span>{String(useHighlightSupport())}</span>;
    }
    const { container, unmount } = render(<S />);
    expect(container.textContent).toBe("true");
    unmount();
    uninstallFakeHighlights();
    const second = render(<S />);
    expect(second.container.textContent).toBe("false");
  });
});

describe("option stability edge cases", () => {
  it("handles circular option objects", () => {
    env = installFakeHighlights();
    const circular: Record<string, unknown> = { block: "center" };
    circular.self = circular;
    function C() {
      const ref = useRef<HTMLDivElement>(null);
      api = useTextHighlight(ref, "zz", { scrollIntoView: circular as ScrollIntoViewOptions });
      return <div ref={ref}>zz</div>;
    }
    render(<C />);
    expect(api.count).toBe(1);
  });
});
