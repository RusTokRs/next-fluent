import type { DomainConfig, Pathnames } from './types.js';
type Params = Record<string, string | string[]>;
interface Match {
    template: string;
    params: Params;
}
export declare function externalTemplate(internal: string, locale: string, pathnames?: Pathnames): string;
export declare function findInternalPath(pathname: string, locale: string, pathnames?: Pathnames, allowExplicitTemplate?: boolean): Match | null;
export declare function renderTemplate(template: string, params: Params): string;
export declare function localizePath(pathname: string, sourceLocale: string, targetLocale: string, pathnames?: Pathnames, query?: Record<string, unknown>, locales?: readonly string[], allowExplicitTemplate?: boolean): {
    pathname: string;
    consumed: string[];
};
export declare function rewriteLocalizedPath(pathname: string, locale: string, pathnames?: Pathnames): string;
export declare function validatePathnames(locales: readonly string[], pathnames?: Pathnames): void;
export declare function validateRouteEnvironment(locales: readonly string[], domains?: readonly DomainConfig[], basePath?: string): void;
export {};
