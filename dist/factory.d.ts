import type { Formatter, GetTranslationsOptions, I18nConfig, Navigation, Translations } from './types.js';
import { createI18nMiddleware } from './middleware.js';
import { type ForLocaleOptions } from './server.js';
import type { MessageSource } from './catalog.js';
/**
 * Options accepted by `I18nRuntime.forLocale()`: everything the server entry
 * takes, minus the instance-scoped request loader the runtime supplies itself.
 */
export type RuntimeForLocaleOptions = Omit<ForLocaleOptions, 'requestConfig'>;
export interface I18nRuntime {
    readonly config: I18nConfig;
    readonly middleware: ReturnType<typeof createI18nMiddleware>;
    readonly getLocale: () => Promise<string>;
    readonly getTranslations: (options?: string | GetTranslationsOptions) => Promise<Translations>;
    readonly forLocale: (locale: string, options?: string | RuntimeForLocaleOptions) => Promise<Translations>;
    readonly getMessages: (locale?: string) => Promise<MessageSource>;
    readonly getFormatter: (options?: {
        locale?: string;
        timeZone?: string;
    }) => Promise<Formatter>;
    readonly getStaticParams: () => {
        locale: string;
    }[];
    readonly navigation: Navigation;
}
export declare function createI18n(input: I18nConfig): I18nRuntime;
