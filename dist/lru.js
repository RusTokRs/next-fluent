class LRUCache {
  constructor(maxSize, maxWeight = Infinity) {
    this.maxWeight = maxWeight;
    if (!Number.isInteger(maxSize) || maxSize <= 0) {
      throw new Error(
        `[next-fluent] LRUCache size must be a positive integer (received ${maxSize}).`
      );
    }
    if (!(maxWeight > 0)) {
      throw new Error("[next-fluent] LRUCache weight budget must be positive.");
    }
    this.maxSize = maxSize;
  }
  maxWeight;
  map = /* @__PURE__ */ new Map();
  maxSize;
  totalWeight = 0;
  get(key) {
    const entry = this.map.get(key);
    if (!entry) return void 0;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }
  set(key, value, weight = 1) {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new Error("[next-fluent] LRUCache entry weight must be finite and nonnegative.");
    }
    this.delete(key);
    if (weight > this.maxWeight) return;
    while (this.map.size >= this.maxSize || this.totalWeight + weight > this.maxWeight) {
      const oldest = this.map.keys().next().value;
      if (oldest === void 0) break;
      this.delete(oldest);
    }
    this.map.set(key, { value, weight });
    this.totalWeight += weight;
  }
  has(key) {
    return this.map.has(key);
  }
  delete(key) {
    const entry = this.map.get(key);
    if (!entry) return false;
    this.totalWeight -= entry.weight;
    return this.map.delete(key);
  }
  clear() {
    this.map.clear();
    this.totalWeight = 0;
  }
  get size() {
    return this.map.size;
  }
}
export {
  LRUCache
};
