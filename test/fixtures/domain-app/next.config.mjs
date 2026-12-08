import createNextFluentPlugin from '@rustokrs/next-fluent/plugin';

export default createNextFluentPlugin('./i18n/request.ts')({ basePath: '/app' });
