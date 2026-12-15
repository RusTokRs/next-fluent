export class LRUCache<V> {
  private readonly map = new Map<string, { value: V; weight: number }>();
  private readonly maxSize: number;
  private totalWeight = 0;

  constructor(maxSize: number, private readonly maxWeight = Infinity) {
    if (!Number.isInteger(maxSize) || maxSize <= 0) {
      throw new Error(
        `[next-fluent] LRUCache size must be a positive integer (received ${maxSize}).`
      );
    }
    if (!(maxWeight > 0)) {
      throw new Error('[next-fluent] LRUCache weight budget must be positive.');
    }
    this.maxSize = maxSize;
  }

  get(key: string): V | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    // Re-insert to move to MRU (most recently used), including undefined values.
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V, weight = 1): void {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new Error('[next-fluent] LRUCache entry weight must be finite and nonnegative.');
    }
    this.delete(key);
    // Oversized entries are usable by callers, but not retained in the cache.
    if (weight > this.maxWeight) return;
    while (this.map.size >= this.maxSize || this.totalWeight + weight > this.maxWeight) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.delete(oldest);
    }
    this.map.set(key, { value, weight });
    this.totalWeight += weight;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  delete(key: string): boolean {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.totalWeight -= entry.weight;
    return this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
    this.totalWeight = 0;
  }

  get size(): number {
    return this.map.size;
  }
}
