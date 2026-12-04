import { headers } from 'next/headers';
import {
  getFormatter,
  getFormats,
  getLocale,
  getMessages,
  getNow,
  getRequestStore,
  getTimeZone,
  getTranslations,
} from 'next-fluent/server';

// Nothing here pins the locale, so getLocale() has to resolve it the way an
// app that does not call setRequestLocale does. The route is excluded from
// the middleware matcher (see middleware.ts) so that the decision is the
// server helper's own and not the middleware's forwarded header.
//
// Load the other locale first, then the active one. Its request config must not
// seed shared defaults, time zone, instant or format presets for this request.
export const dynamic = 'force-dynamic';

export default async function Probe() {
  const requestHeaders = await headers();
  const formatsFirst = requestHeaders.get('x-probe-formats-first') === '1' ? await getFormats() : undefined;
  const locale = await getLocale();
  const otherLocale = locale === 'ru' ? 'en' : 'ru';
  await getTranslations({ locale: otherLocale });

  const t = await getTranslations();
  const now = getNow();
  const timeZone = getTimeZone();
  const formatter = await getFormatter();
  const formats = await getFormats();
  const messages = await getMessages();
  const store = getRequestStore();

  return (
    <main
      data-probe-locale={locale}
      data-probe-header={requestHeaders.get('x-next-locale') ?? ''}
      data-probe-cookie={requestHeaders.get('cookie') ?? ''}
      data-probe-accept-language={requestHeaders.get('accept-language') ?? ''}
      data-probe-now={now.toISOString()}
      data-probe-timezone={timeZone}
      data-probe-formatted-date={formatter.dateTime(now)}
      data-probe-formats={formats?.number ? Object.keys(formats.number).sort().join(',') : ''}
      data-probe-formats-first={formatsFirst?.number ? Object.keys(formatsFirst.number).sort().join(',') : ''}
      data-probe-config-marker={String(store.defaultTranslationValues?.configMarker ?? '')}
      data-probe-price={formatter.number(1234.5, 'price')}
      data-probe-messages={typeof messages === 'string' ? String(messages.length) : 'json'}
      data-probe-hello={t('hello')}
    >
      probe
    </main>
  );
}
