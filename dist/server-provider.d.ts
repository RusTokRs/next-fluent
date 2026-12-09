import React from 'react';
import type { NamespaceSelection } from './types.js';
export interface FluentServerProviderProps {
    children: React.ReactNode;
    locale?: string;
    /** Load and forward only these namespaces (plus their referenced messages and terms). */
    namespace?: NamespaceSelection;
}
/** Loads one request snapshot and forwards its serializable values to the client boundary. */
export declare function FluentServerProvider({ children, locale, namespace }: FluentServerProviderProps): Promise<React.FunctionComponentElement<import("./client.js").FluentProviderProps>>;
