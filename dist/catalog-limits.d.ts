export declare const MAX_FTL_RESOURCE_BYTES: number;
export declare const MAX_FTL_CATALOG_BYTES: number;
export declare const MAX_FTL_RESOURCES = 512;
export declare function resourceBytes(source: string): number;
export declare function checkSourceEnvelope(source: string | readonly string[]): number;
export declare function checkFtlDepth(source: string): void;
