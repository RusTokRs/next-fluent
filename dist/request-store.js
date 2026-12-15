import { cache } from "react";
const getRequestStore = cache(() => ({
  bundles: /* @__PURE__ */ new Map()
}));
function clearRequestDefaults(store) {
  store.defaultTranslationValues = void 0;
  store.timeZone = void 0;
  store.now = void 0;
  store.formats = void 0;
  store.useIsolating = void 0;
  store.onError = void 0;
  store.getMessageFallback = void 0;
  store.strictNamespace = void 0;
  store.bundles.clear();
}
function syncRequestConfigRevision(store, revision) {
  if (store.configRevision !== void 0 && store.configRevision !== revision) {
    clearRequestDefaults(store);
  }
  store.configRevision = revision;
  return store;
}
function isRequestScopeActive() {
  return getRequestStore() === getRequestStore();
}
function requestLocale() {
  return getRequestStore().locale;
}
export {
  clearRequestDefaults,
  getRequestStore,
  isRequestScopeActive,
  requestLocale,
  syncRequestConfigRevision
};
