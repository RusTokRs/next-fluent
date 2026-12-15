import { FluentBundle, FluentResource, type FluentFunction } from '@fluent/bundle';
export interface CreateFluentBundleOptions {
    useIsolating?: boolean;
    /** Default zone for DATETIME instants in this bundle. */
    timeZone?: string;
    functions?: Record<string, FluentFunction>;
    disableCache?: boolean;
}
import { LRUCache } from './lru.js';
export { LRUCache };
export declare function computeSourceHash(source: string | readonly string[]): string;
export declare function getOrCreateResource(source: string): FluentResource;
export declare function getCachedFluentBundle(locale: string, rawSource: string | readonly string[], options?: CreateFluentBundleOptions): FluentBundle;
export declare function clearBundleCache(): void;
export declare function getBundleCacheStats(): {
    resourceCount: number;
    bundleCount: number;
};
