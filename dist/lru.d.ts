export declare class LRUCache<V> {
    private readonly maxWeight;
    private readonly map;
    private readonly maxSize;
    private totalWeight;
    constructor(maxSize: number, maxWeight?: number);
    get(key: string): V | undefined;
    set(key: string, value: V, weight?: number): void;
    has(key: string): boolean;
    delete(key: string): boolean;
    clear(): void;
    get size(): number;
}
