import { headers } from 'next/headers';
import {
  getFormatter,
  getLocale,
  getNow,
  getRequestConfigSnapshot,
  getTimeZone,
} from '@rustokrs/next-fluent/server';

// Reads request headers on purpose: this route is expected to stay dynamic so
// the static routes prove that next-fluent does not force dynamic rendering.
// getLocale() here also proves that the request scope is per-request: the
// layout's setRequestLocale must reach the page, and concurrent requests for
// different locales must not see each other's store (V4-16).
export default async function Live() {
  const headerLocale = (await headers()).get('x-next-locale');
  const scopeLocale = await getLocale();
  const otherLocale = scopeLocale === 'ru' ? 'en' : 'ru';
  const ownSnapshot = await getRequestConfigSnapshot(scopeLocale);
  const ownSnapshotNow = ownSnapshot.now.toISOString();
  // Neither the snapshot nor getNow() may expose the mutable Date stored for
  // the request; one component must not change the instant seen by its siblings.
  ownSnapshot.now.setTime(0);
  const exposedNow = getNow();
  exposedNow.setTime(0);
  const nowAfterMutation = getNow();

  // A snapshot for another locale is a read-only side query (V6-07).
  const snapshot = await getRequestConfigSnapshot(otherLocale);
  const scopeLocaleAfterSnapshot = await getLocale();
  const timeZoneAfterSnapshot = getTimeZone();
  const nowAfterSnapshot = getNow();
  // This locale deliberately has no request-specific time zone, instant or
  // format presets. A side lookup must not inherit the active locale's values.
  const sideLocale = 'en-x-side';
  const sideSnapshot = await getRequestConfigSnapshot(sideLocale);
  const sideFormatter = await getFormatter({ locale: sideLocale });
  const sideFormatterPrice = sideFormatter.number(1234.5, 'price');

  return (
    <main
      data-header-locale={headerLocale}
      data-scope-locale={scopeLocale}
      data-snapshot-locale={snapshot.locale}
      data-scope-locale-after-snapshot={scopeLocaleAfterSnapshot}
      data-own-snapshot-timezone={ownSnapshot.timeZone}
      data-own-snapshot-now={ownSnapshotNow}
      data-scope-now-after-mutation={nowAfterMutation.toISOString()}
      data-scope-timezone-after-snapshot={timeZoneAfterSnapshot}
      data-scope-now-after-snapshot={nowAfterSnapshot.toISOString()}
      data-side-snapshot-timezone={sideSnapshot.timeZone}
      data-side-snapshot-now={sideSnapshot.now.toISOString()}
      data-side-formatter-timezone={sideFormatter.timeZone ?? ''}
      data-side-formatter-price={sideFormatterPrice}
    >
      live
    </main>
  );
}
