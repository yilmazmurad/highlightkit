/** Minimal in-memory implementation of CSS.highlights + Highlight for jsdom. */
export class FakeHighlight extends Set<AbstractRange> {
  priority = 0;
  type: HighlightType = "highlight";
  constructor(...ranges: AbstractRange[]) {
    super(ranges);
  }
}

export interface FakeEnv {
  CSS: { highlights: Map<string, FakeHighlight> };
  Highlight: typeof FakeHighlight;
}

export function installFakeHighlights(): FakeEnv {
  const env: FakeEnv = { CSS: { highlights: new Map() }, Highlight: FakeHighlight };
  Object.defineProperty(globalThis, "CSS", { value: env.CSS, configurable: true, writable: true });
  Object.defineProperty(globalThis, "Highlight", { value: FakeHighlight, configurable: true, writable: true });
  return env;
}

export function uninstallFakeHighlights(): void {
  Reflect.deleteProperty(globalThis, "CSS");
  Reflect.deleteProperty(globalThis, "Highlight");
}

export function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.appendChild(root);
  return root;
}

export function highlightedTexts(env: FakeEnv, name: string): string[] {
  const h = env.CSS.highlights.get(name);
  return h ? [...h].map((r) => r.toString()) : [];
}

export async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}
