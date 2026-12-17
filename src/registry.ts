import { getHighlightConstructor, getHighlightRegistry, type HighlightEnvironment } from "./support.js";

export interface RegistryOptions {
  /** Environment to read `CSS.highlights` from. Defaults to `globalThis`. */
  env?: HighlightEnvironment | undefined;
}

export interface SetHighlightOptions {
  /** Higher priority wins when highlights overlap. Default `0`. */
  priority?: number | undefined;
  /** Semantic type exposed to assistive technologies. */
  type?: HighlightType | undefined;
}

/**
 * Thin, safe wrapper over `CSS.highlights`. When the API is missing every method
 * is a no-op, so callers never need feature checks. `clear()`/`dispose()` only
 * remove names this instance registered, never highlights owned by other code.
 */
export class HighlightRegistryClient {
  readonly #env: HighlightEnvironment | undefined;
  readonly #owned = new Set<string>();

  constructor(options: RegistryOptions = {}) {
    this.#env = options.env ?? (typeof globalThis === "undefined" ? undefined : (globalThis as unknown as HighlightEnvironment));
  }

  get supported(): boolean {
    return getHighlightRegistry(this.#env) !== undefined;
  }

  /** Names currently registered by this client. */
  get names(): readonly string[] {
    return [...this.#owned];
  }

  /** Registers (or replaces) a named highlight. Returns `false` when unsupported. */
  set(name: string, ranges: Iterable<AbstractRange>, options: SetHighlightOptions = {}): boolean {
    const registry = getHighlightRegistry(this.#env);
    const Ctor = getHighlightConstructor(this.#env);
    if (!registry || !Ctor) return false;
    const highlight = new Ctor(...ranges);
    if (options.priority !== undefined) highlight.priority = options.priority;
    if (options.type !== undefined) highlight.type = options.type;
    registry.set(name, highlight);
    this.#owned.add(name);
    return true;
  }

  /** Removes a highlight registered by this client. */
  delete(name: string): boolean {
    if (!this.#owned.has(name)) return false;
    this.#owned.delete(name);
    const registry = getHighlightRegistry(this.#env);
    return registry ? registry.delete(name) : false;
  }

  has(name: string): boolean {
    return this.#owned.has(name);
  }

  /** Removes every highlight registered by this client. */
  clear(): void {
    const registry = getHighlightRegistry(this.#env);
    for (const name of this.#owned) registry?.delete(name);
    this.#owned.clear();
  }

  /** Alias of {@link clear}. */
  dispose(): void {
    this.clear();
  }
}
