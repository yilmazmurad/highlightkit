/** Minimal view of the parts of the global scope highlightkit touches. */
export interface HighlightEnvironment {
  readonly CSS?: { readonly highlights?: HighlightRegistry } | undefined;
  readonly Highlight?: typeof Highlight | undefined;
}

function defaultEnvironment(): HighlightEnvironment | undefined {
  return typeof globalThis === "undefined" ? undefined : (globalThis as unknown as HighlightEnvironment);
}

/**
 * `true` when the CSS Custom Highlight API (`CSS.highlights` + `Highlight`) is available.
 * Safe to call during SSR (returns `false`).
 */
export function isHighlightSupported(env: HighlightEnvironment | undefined = defaultEnvironment()): boolean {
  if (!env) return false;
  const registry = env.CSS?.highlights;
  return (
    typeof env.Highlight === "function" &&
    registry !== undefined &&
    registry !== null &&
    typeof registry.set === "function" &&
    typeof registry.delete === "function"
  );
}

/** Returns the global highlight registry, or `undefined` when unsupported / during SSR. */
export function getHighlightRegistry(env: HighlightEnvironment | undefined = defaultEnvironment()): HighlightRegistry | undefined {
  return isHighlightSupported(env) ? env?.CSS?.highlights : undefined;
}

/** Constructor for `Highlight`, or `undefined` when unsupported. */
export function getHighlightConstructor(env: HighlightEnvironment | undefined = defaultEnvironment()): typeof Highlight | undefined {
  return isHighlightSupported(env) ? env?.Highlight : undefined;
}
