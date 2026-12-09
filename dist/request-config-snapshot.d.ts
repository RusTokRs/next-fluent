import type { Formats } from './types.js';
/** Make a caller-owned copy of every named Intl preset and its option record. */
export declare function cloneFormats(formats: Formats | undefined): Formats | undefined;
/**
 * Copy the mutable parts of a request-config result. The request cache keeps
 * one private snapshot; each loadConfig() call takes another copy before it
 * returns data to a translator or to a public snapshot/getMessages API.
 */
export declare function snapshotRequestConfigResult(value: unknown): unknown;
