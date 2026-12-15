/*! Adapted from Project Fluent, @fluent/bundle 0.19.1 (resolver.ts, scope.ts).
 * Copyright Project Fluent contributors; Apache-2.0.
 * Upstream: https://github.com/projectfluent/fluent.js/tree/%40fluent/bundle%400.19.1/fluent-bundle/src
 * See src/FLUENT-UPSTREAM-LICENSE.txt and src/FLUENT-UPSTREAM-NOTICE.txt.
 * Local modifications: restore nested term frames in finally; share the
 * installed parser/types/memoizer; avoid entering failed term calls;
 * bound work, expression depth, placeables and UTF-8 buffers.
 */
import {
  FluentBundle,
  FluentType,
  FluentNone,
  FluentNumber,
  FluentDateTime
} from "@fluent/bundle";
const MAX_PLACEABLES = 100;
const MAX_RESOLUTION_STEPS = 4096;
const MAX_FORMATTED_BYTES = 1024 * 1024;
const MAX_EXPRESSION_DEPTH = 100;
const MAX_INTL_CACHE_ENTRIES = 64;
const MAX_INTL_CACHE_KEY_LENGTH = 1024;
class ResolverLimitError extends RangeError {
}
function boundedUtf8Length(value, remaining) {
  if (value.length > remaining) throw new ResolverLimitError("Fluent output exceeds the 1048576-byte limit");
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c <= 127) bytes++;
    else if (c <= 2047) bytes += 2;
    else if (c >= 55296 && c <= 56319 && value.charCodeAt(i + 1) >= 56320 && value.charCodeAt(i + 1) <= 57343) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > remaining) throw new ResolverLimitError("Fluent output exceeds the 1048576-byte limit");
  }
  return bytes;
}
const FSI = "\u2068";
const PDI = "\u2069";
function match(scope, selector, key) {
  if (key === selector) {
    return true;
  }
  if (key instanceof FluentNumber && selector instanceof FluentNumber && key.value === selector.value) {
    return true;
  }
  if (selector instanceof FluentNumber && typeof key === "string") {
    const category = scope.memoizeIntlObject(
      Intl.PluralRules,
      // Keep the admitted decimal domain when no explicit rounding
      // precision was supplied; Intl otherwise defaults to three digits.
      { ...selector.opts, maximumFractionDigits: selector.opts.maximumFractionDigits ?? 19 }
    ).select(selector.value);
    if (key === category) {
      return true;
    }
  }
  return false;
}
function getDefault(scope, variants, star) {
  scope.consumeStep();
  if (variants[star]) {
    return resolvePattern(scope, variants[star].value);
  }
  scope.reportError(new RangeError("No default"));
  return new FluentNone();
}
function getArguments(scope, args, chargeStrings = true, allowUnresolved = false) {
  const positional = [];
  const named = /* @__PURE__ */ Object.create(null);
  for (const arg of args) {
    scope.consumeStep();
    const before = scope.errors?.length ?? 0;
    const value = resolveExpression(scope, arg.type === "narg" ? arg.value : arg);
    if (!allowUnresolved) {
      if ((scope.errors?.length ?? 0) !== before) return void 0;
      if (value instanceof FluentNone) {
        scope.reportError(new ReferenceError("Unresolved Fluent call argument"));
        return void 0;
      }
    }
    if (chargeStrings && typeof value === "string") scope.chargeArgument(value);
    if (arg.type === "narg") named[arg.name] = value;
    else positional.push(value);
  }
  return { positional, named };
}
function resolveExpression(scope, expr) {
  scope.consumeStep();
  scope.enterExpression();
  try {
    return resolveExpressionInner(scope, expr);
  } finally {
    scope.leaveExpression();
  }
}
function resolveExpressionInner(scope, expr) {
  switch (expr.type) {
    case "str":
      return expr.value;
    case "num":
      return new FluentNumber(expr.value, {
        minimumFractionDigits: expr.precision
      });
    case "var":
      return resolveVariableReference(scope, expr);
    case "mesg":
      return resolveMessageReference(scope, expr);
    case "term":
      return resolveTermReference(scope, expr);
    case "func":
      return resolveFunctionReference(scope, expr);
    case "select":
      return resolveSelectExpression(scope, expr);
    default:
      return new FluentNone();
  }
}
function resolveVariableReference(scope, { name }) {
  let arg;
  if (scope.params) {
    if (Object.prototype.hasOwnProperty.call(scope.params, name)) {
      arg = scope.params[name];
    } else {
      return new FluentNone(`$${name}`);
    }
  } else if (scope.args && Object.prototype.hasOwnProperty.call(scope.args, name)) {
    arg = scope.args[name];
  } else {
    scope.reportError(new ReferenceError(`Unknown variable: $${name}`));
    return new FluentNone(`$${name}`);
  }
  if (arg instanceof FluentNone) {
    scope.reportError(new ReferenceError(`Missing variable: $${name}`));
    return new FluentNone(`$${name}`);
  }
  if (arg instanceof FluentType) {
    return arg;
  }
  switch (typeof arg) {
    case "string":
      return arg;
    case "number":
      return new FluentNumber(arg);
    case "object":
      if (FluentDateTime.supportsValue(arg)) {
        return new FluentDateTime(arg);
      }
    // eslint-disable-next-line no-fallthrough
    default:
      scope.reportError(
        new TypeError(`Variable type not supported: $${name}, ${typeof arg}`)
      );
      return new FluentNone(`$${name}`);
  }
}
function resolveMessageReference(scope, { name, attr }) {
  const message = scope.bundle._messages.get(name);
  if (!message) {
    scope.reportError(new ReferenceError(`Unknown message: ${name}`));
    return new FluentNone(name);
  }
  if (attr) {
    const attribute = Object.hasOwn(message.attributes, attr) ? message.attributes[attr] : void 0;
    if (attribute !== void 0) {
      return resolvePattern(scope, attribute);
    }
    scope.reportError(new ReferenceError(`Unknown attribute: ${attr}`));
    return new FluentNone(`${name}.${attr}`);
  }
  if (message.value !== null) {
    return resolvePattern(scope, message.value);
  }
  scope.reportError(new ReferenceError(`No value: ${name}`));
  return new FluentNone(name);
}
function resolveTermReference(scope, { name, attr, args }) {
  const id = `-${name}`;
  const term = scope.bundle._terms.get(id);
  if (!term) {
    scope.reportError(new ReferenceError(`Unknown term: ${id}`));
    return new FluentNone(id);
  }
  const pattern = attr ? Object.hasOwn(term.attributes, attr) ? term.attributes[attr] : void 0 : term.value;
  if (pattern === void 0) {
    scope.reportError(new ReferenceError(`Unknown attribute: ${attr}`));
    return new FluentNone(`${id}.${attr}`);
  }
  const previous = scope.params;
  const resolved = getArguments(scope, args);
  if (!resolved) return new FluentNone(id);
  scope.params = resolved.named;
  try {
    return resolvePattern(scope, pattern);
  } finally {
    scope.params = previous;
  }
}
function resolveFunctionReference(scope, { name, args }) {
  const func = Object.hasOwn(scope.bundle._functions, name) ? scope.bundle._functions[name] : void 0;
  if (!func) {
    scope.reportError(new ReferenceError(`Unknown function: ${name}()`));
    return new FluentNone(`${name}()`);
  }
  if (typeof func !== "function") {
    scope.reportError(new TypeError(`Function ${name}() is not callable`));
    return new FluentNone(`${name}()`);
  }
  try {
    const interpolationGuard = name === VALUE_GUARD;
    const internalGuard = interpolationGuard || name === SELECT_GUARD;
    const before = scope.errors?.length ?? 0;
    const resolved = getArguments(scope, args, !interpolationGuard, internalGuard);
    if (!resolved) return new FluentNone(`${name}()`);
    if (internalGuard && (scope.errors?.length ?? 0) !== before) {
      return resolved.positional[0] ?? new FluentNone();
    }
    const value = func(resolved.positional, resolved.named);
    if (!internalGuard && typeof value === "string") scope.chargeArgument(value);
    return value;
  } catch (err) {
    scope.reportError(err);
    return new FluentNone(`${name}()`);
  }
}
function resolveSelectExpression(scope, { selector, variants, star }) {
  const before = scope.errors?.length ?? 0;
  const sel = resolveExpression(scope, selector);
  if ((scope.errors?.length ?? 0) !== before) return "";
  if (sel instanceof FluentNone) {
    return getDefault(scope, variants, star);
  }
  for (const variant of variants) {
    scope.consumeStep();
    const key = resolveExpression(scope, variant.key);
    if (match(scope, sel, key)) {
      return resolvePattern(scope, variant.value);
    }
  }
  return getDefault(scope, variants, star);
}
function resolveComplexPattern(scope, ptn) {
  if (scope.dirty.has(ptn)) {
    scope.reportError(new RangeError("Cyclic reference"));
    return new FluentNone();
  }
  scope.dirty.add(ptn);
  const result = [];
  let remaining = MAX_FORMATTED_BYTES;
  const append = (value) => {
    remaining -= boundedUtf8Length(value, remaining);
    result.push(value);
  };
  const useIsolating = scope.bundle._useIsolating && ptn.length > 1;
  try {
    for (const elem of ptn) {
      scope.consumeStep();
      if (typeof elem === "string") {
        append(scope.bundle._transform(elem));
        continue;
      }
      scope.consumePlaceable();
      if (useIsolating) append(FSI);
      append(resolveExpression(scope, elem).toString(scope));
      if (useIsolating) append(PDI);
    }
    return result.join("");
  } finally {
    scope.dirty.delete(ptn);
  }
}
function resolvePattern(scope, value) {
  if (typeof value === "string") {
    scope.consumeStep();
    const transformed = scope.bundle._transform(value);
    boundedUtf8Length(transformed, MAX_FORMATTED_BYTES);
    return transformed;
  }
  return resolveComplexPattern(scope, value);
}
class Scope {
  /** The bundle for which the given resolution is happening. */
  bundle;
  /** The list of errors collected while resolving. */
  errors;
  /** A dict of developer-provided variables. */
  args;
  /**
   * The Set of patterns already encountered during this resolution.
   * Used to detect and prevent cyclic resolutions.
   * @ignore
   */
  dirty = /* @__PURE__ */ new WeakSet();
  /** A dict of parameters passed to a TermReference. */
  params = null;
  /**
   * The running count of placeables resolved so far.
   * Used to detect the Billion Laughs and Quadratic Blowup attacks.
   * @ignore
   */
  placeables = 0;
  remainingSteps = MAX_RESOLUTION_STEPS;
  remainingArguments = MAX_FORMATTED_BYTES;
  remainingDiagnostics = MAX_FORMATTED_BYTES;
  expressionDepth = 0;
  consumeStep() {
    if (this.remainingSteps === 0) throw new ResolverLimitError("Fluent resolution exceeds the 4096-step budget");
    this.remainingSteps--;
  }
  consumePlaceable() {
    if (this.placeables === MAX_PLACEABLES) throw new ResolverLimitError("Too many placeables expanded: max allowed is 100");
    this.placeables++;
  }
  enterExpression() {
    if (this.expressionDepth === MAX_EXPRESSION_DEPTH) throw new ResolverLimitError("Fluent expression depth exceeds 100");
    this.expressionDepth++;
  }
  leaveExpression() {
    this.expressionDepth--;
  }
  chargeArgument(value) {
    this.remainingArguments -= boundedUtf8Length(value, this.remainingArguments);
  }
  constructor(bundle, errors, args) {
    this.bundle = bundle;
    this.errors = errors;
    this.args = args;
  }
  reportError(error) {
    if (error instanceof ResolverLimitError || !this.errors || !(error instanceof Error)) {
      throw error;
    }
    this.remainingDiagnostics -= boundedUtf8Length(error.message, this.remainingDiagnostics);
    this.errors.push(error);
  }
  memoizeIntlObject(ctor, opts) {
    let cache = this.bundle._intls.get(ctor);
    if (!cache) {
      cache = {};
      this.bundle._intls.set(ctor, cache);
    }
    const id = JSON.stringify(opts);
    if (Object.hasOwn(cache, id)) return cache[id];
    const formatter = ctor === Intl.NumberFormat ? new Intl.NumberFormat(this.bundle.locales, opts) : ctor === Intl.DateTimeFormat ? new Intl.DateTimeFormat(this.bundle.locales, opts) : new Intl.PluralRules(this.bundle.locales, opts);
    if (id.length <= MAX_INTL_CACHE_KEY_LENGTH && Object.keys(cache).length < MAX_INTL_CACHE_ENTRIES) {
      cache[id] = formatter;
    }
    return formatter;
  }
}
const SELECT_GUARD = "#next-fluent-numeric-selector";
const VALUE_GUARD = "#next-fluent-required-value";
class ScopedFluentBundle extends FluentBundle {
  sharedCatalog = false;
  /** @internal Published source-aware snapshots must not be modified. */
  sealSharedCatalog() {
    this.sharedCatalog = true;
    Object.freeze(this.locales);
    Object.freeze(this._functions);
    Object.freeze(this);
  }
  addResource(...args) {
    if (this.sharedCatalog) {
      throw new TypeError("[next-fluent] Shared Fluent bundles are read-only; use disableCache: true to add resources.");
    }
    return super.addResource(...args);
  }
  formatPattern(pattern, args = null, errors = null) {
    const scope = new Scope(this, errors, args);
    try {
      const formatted = resolvePattern(scope, pattern).toString(scope);
      boundedUtf8Length(formatted, MAX_FORMATTED_BYTES);
      return formatted;
    } catch (error) {
      if (errors && error instanceof Error) {
        if (error instanceof ResolverLimitError) {
          errors.push(error);
          return "";
        }
        try {
          scope.reportError(error);
        } catch (limit) {
          if (!(limit instanceof ResolverLimitError)) throw limit;
          errors.push(limit);
          return "";
        }
        return new FluentNone().toString(scope);
      }
      throw error;
    }
  }
}
export {
  SELECT_GUARD,
  ScopedFluentBundle,
  VALUE_GUARD
};
