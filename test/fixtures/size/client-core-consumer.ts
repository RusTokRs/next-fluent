/**
 * Minimal client consumer: a provider and translated UI, without navigation.
 * This measures the cost paid by apps that do not import LocalizedLink or the
 * routing helpers. Keep imports on the published client entry.
 */
import {
  FluentProvider,
  FormattedMessage,
  useLocale,
  useTranslations,
} from '@rustokrs/next-fluent/client';

export {
  FluentProvider,
  FormattedMessage,
  useLocale,
  useTranslations,
};
