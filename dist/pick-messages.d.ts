import { type MessageSource } from './catalog';
import type { NamespaceSelection } from './types';
export interface PickMessagesOptions {
    /**
     * Keep the shared terms (`-brand`) the namespace references. Defaults to
     * `true`; message references (`{ other-message }`) are always kept. When
     * false, term references are neither followed nor validated; the caller is
     * responsible for making those terms available by another means.
     */
    keepTerms?: boolean;
}
/**
 * Returns the FTL source for the selected namespace(s) only. Invalid message
 * references, included term references and reachable dependency cycles throw
 * instead of producing an invalid client payload. Without a namespace the source is returned unchanged (arrays
 * are joined), so call sites can pass it unconditionally.
 */
export declare function pickMessages(messages: MessageSource, namespace?: NamespaceSelection, options?: PickMessagesOptions): string;
/** Message ids present in a catalog — useful for tests and the `check` CLI. */
export declare function listMessageKeys(messages: MessageSource): string[];
