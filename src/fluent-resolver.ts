/*! Adapted from Project Fluent, @fluent/bundle 0.19.1 (resolver.ts, scope.ts).
 * Copyright Project Fluent contributors; Apache-2.0.
 * Upstream: https://github.com/projectfluent/fluent.js/tree/%40fluent/bundle%400.19.1/fluent-bundle/src
 * See src/FLUENT-UPSTREAM-LICENSE.txt and src/FLUENT-UPSTREAM-NOTICE.txt.
 * Local modifications: restore nested term frames in finally; share the
 * installed parser/types/memoizer; avoid entering failed term calls;
 * bound work, expression depth, placeables and UTF-8 buffers.
 */
/**
 * The role of the Fluent resolver is to format a `Pattern` to an instance of
 * `FluentValue`. For performance reasons, primitive strings are considered
 * such instances, too.
 *
 * Translations can contain references to other messages or variables,
 * conditional logic in form of select expressions, traits which describe their
 * grammatical features, and can use Fluent builtins which make use of the
 * `Intl` formatters to format numbers and dates into the bundle's languages.
 * See the documentation of the Fluent syntax for more information.
 *
 * In case of errors the resolver will try to salvage as much of the
 * translation as possible. In rare situations where the resolver didn't know
 * how to recover from an error it will return an instance of `FluentNone`.
 *
 * All expressions resolve to an instance of `FluentValue`. The caller should
 * use the `toString` method to convert the instance to a native value.
 *
 * Functions in this file pass around an instance of the `Scope` class, which
 * stores the data required for successful resolution and error recovery.
 */

import { FluentBundle, FluentType, FluentNone, FluentNumber, FluentDateTime,
  type FluentValue, type FluentVariable, type FluentResource } from '@fluent/bundle';

// Derive the upstream AST types from the pinned public package, without
// importing a second copy of Fluent's runtime classes.
type Pattern = NonNullable<FluentResource['body'][number]['value']>;
type ComplexPattern = Extract<Pattern, unknown[]>;
type Expression = Exclude<ComplexPattern[number], string>;
type SelectExpression = Extract<Expression, { type: 'select' }>;
type Variant = SelectExpression['variants'][number];
type VariableReference = Extract<Expression, { type: 'var' }>;
type MessageReference = Extract<Expression, { type: 'mesg' }>;
type TermReference = Extract<Expression, { type: 'term' }>;
type FunctionReference = Extract<Expression, { type: 'func' }>;
type NamedArgument = Extract<FunctionReference['args'][number], { type: 'narg' }>;


/**
 * The maximum number of placeables which can be expanded in a single call to
 * `formatPattern`. The limit protects against the Billion Laughs and Quadratic
 * Blowup attacks. See https://msdn.microsoft.com/en-us/magazine/ee335713.aspx.
 */
const MAX_PLACEABLES = 100;
const MAX_RESOLUTION_STEPS = 4096;
const MAX_FORMATTED_BYTES = 1024 * 1024;
const MAX_EXPRESSION_DEPTH = 100;
const MAX_INTL_CACHE_ENTRIES = 64;
const MAX_INTL_CACHE_KEY_LENGTH = 1024;

// Fatal limits must bypass recoverable function errors.
class ResolverLimitError extends RangeError {}

// Count UTF-8 bytes without allocating a second copy. Unpaired surrogates
// count as three bytes, like TextEncoder's replacement character.
function boundedUtf8Length(value: string, remaining: number): number {
  if (value.length > remaining) throw new ResolverLimitError('Fluent output exceeds the 1048576-byte limit');
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c <= 0x7f) bytes++;
    else if (c <= 0x7ff) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff &&
             value.charCodeAt(i + 1) >= 0xdc00 && value.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > remaining) throw new ResolverLimitError('Fluent output exceeds the 1048576-byte limit');
  }
  return bytes;
}

/** Unicode bidi isolation characters. */
const FSI = "\u2068";
const PDI = "\u2069";

/** Helper: match a variant key to the given selector. */
function match(scope: Scope, selector: FluentValue, key: FluentValue): boolean {
  if (key === selector) {
    // Both are strings.
    return true;
  }

  // XXX Consider comparing options too, e.g. minimumFractionDigits.
  if (
    key instanceof FluentNumber &&
    selector instanceof FluentNumber &&
    key.value === selector.value
  ) {
    return true;
  }

  if (selector instanceof FluentNumber && typeof key === "string") {
    const category = scope
      .memoizeIntlObject(
        Intl.PluralRules,
        // Keep the admitted decimal domain when no explicit rounding
        // precision was supplied; Intl otherwise defaults to three digits.
        { ...selector.opts, maximumFractionDigits: selector.opts.maximumFractionDigits ?? 19 }
      )
      .select(selector.value);
    if (key === category) {
      return true;
    }
  }

  return false;
}

/** Helper: resolve the default variant from a list of variants. */
function getDefault(
  scope: Scope,
  variants: Array<Variant>,
  star: number
): FluentValue {
  scope.consumeStep();
  if (variants[star]) {
    return resolvePattern(scope, variants[star].value);
  }

  scope.reportError(new RangeError("No default"));
  return new FluentNone();
}

interface Arguments {
  positional: Array<FluentValue>;
  named: Record<string, FluentValue>;
}

/** Helper: resolve arguments to a call expression. */
function getArguments(
  scope: Scope,
  args: Array<Expression | NamedArgument>,
  chargeStrings = true,
  allowUnresolved = false
): Arguments | undefined {
  const positional: Array<FluentValue> = [];
  const named = Object.create(null) as Record<string, FluentValue>;

  for (const arg of args) {
    scope.consumeStep();
    const before = scope.errors?.length ?? 0;
    const value = resolveExpression(scope, arg.type === "narg" ? arg.value : arg);
    if (!allowUnresolved) {
      // Raw previews may recover the surrounding text, but must not run
      // later arguments or a callback after a failed dependency.
      if ((scope.errors?.length ?? 0) !== before) return undefined;
      if (value instanceof FluentNone) {
        scope.reportError(new ReferenceError("Unresolved Fluent call argument"));
        return undefined;
      }
    }
    if (chargeStrings && typeof value === "string") scope.chargeArgument(value);
    if (arg.type === "narg") named[arg.name] = value;
    else positional.push(value);
  }

  return { positional, named };
}

/** Resolve an expression to a Fluent type. */
function resolveExpression(scope: Scope, expr: Expression): FluentValue {
  scope.consumeStep();
  scope.enterExpression();
  try {
    return resolveExpressionInner(scope, expr);
  } finally {
    scope.leaveExpression();
  }
}

function resolveExpressionInner(scope: Scope, expr: Expression): FluentValue {
  switch (expr.type) {
    case "str":
      return expr.value;
    case "num":
      return new FluentNumber(expr.value, {
        minimumFractionDigits: expr.precision,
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

/** Resolve a reference to a variable. */
function resolveVariableReference(
  scope: Scope,
  { name }: VariableReference
): FluentValue {
  let arg: FluentVariable;
  if (scope.params) {
    // We're inside a TermReference. It's OK to reference undefined parameters.
    if (Object.prototype.hasOwnProperty.call(scope.params, name)) {
      arg = scope.params[name];
    } else {
      return new FluentNone(`$${name}`);
    }
  } else if (
    scope.args &&
    Object.prototype.hasOwnProperty.call(scope.args, name)
  ) {
    // We're in the top-level Pattern or inside a MessageReference. Missing
    // variables references produce ReferenceErrors.
    arg = scope.args[name];
  } else {
    scope.reportError(new ReferenceError(`Unknown variable: $${name}`));
    return new FluentNone(`$${name}`);
  }

  // A supplied missing value is not an omitted term-local parameter.
  if (arg instanceof FluentNone) {
    scope.reportError(new ReferenceError(`Missing variable: $${name}`));
    return new FluentNone(`$${name}`);
  }
  // Return early if the argument already is an instance of FluentType.
  if (arg instanceof FluentType) {
    return arg;
  }

  // Convert the argument to a Fluent type.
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

/** Resolve a reference to another message. */
function resolveMessageReference(
  scope: Scope,
  { name, attr }: MessageReference
): FluentValue {
  const message = scope.bundle._messages.get(name);
  if (!message) {
    scope.reportError(new ReferenceError(`Unknown message: ${name}`));
    return new FluentNone(name);
  }

  if (attr) {
    const attribute = Object.hasOwn(message.attributes, attr) ? message.attributes[attr] : undefined;
    if (attribute !== undefined) {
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

/** Resolve a call to a Term with key-value arguments. */
function resolveTermReference(
  scope: Scope,
  { name, attr, args }: TermReference
): FluentValue {
  const id = `-${name}`;
  const term = scope.bundle._terms.get(id);
  if (!term) {
    scope.reportError(new ReferenceError(`Unknown term: ${id}`));
    return new FluentNone(id);
  }

  // Local patch: resolve the target before evaluating arguments, and
  // restore the previous term frame instead of resetting it to null.
  const pattern = attr
    ? (Object.hasOwn(term.attributes, attr) ? term.attributes[attr] : undefined)
    : term.value;
  if (pattern === undefined) {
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

/** Resolve a call to a Function with positional and key-value arguments. */
function resolveFunctionReference(
  scope: Scope,
  { name, args }: FunctionReference
): FluentValue {
  // Some functions are built-in. Others may be provided by the runtime via
  // the `FluentBundle` constructor.
  const func = Object.hasOwn(scope.bundle._functions, name) ? scope.bundle._functions[name] : undefined;
  if (!func) {
    scope.reportError(new ReferenceError(`Unknown function: ${name}()`));
    return new FluentNone(`${name}()`);
  }

  if (typeof func !== "function") {
    scope.reportError(new TypeError(`Function ${name}() is not callable`));
    return new FluentNone(`${name}()`);
  }

  try {
    // Internal guards are identity checks, not user callbacks or new string
    // materializations. Interpolation is already charged by the output
    // writer; selector arguments still use the cumulative argument budget.
    const interpolationGuard = name === VALUE_GUARD;
    const internalGuard = interpolationGuard || name === SELECT_GUARD;
    const before = scope.errors?.length ?? 0;
    const resolved = getArguments(scope, args, !interpolationGuard, internalGuard);
    if (!resolved) return new FluentNone(`${name}()`);
    // Keep an already-diagnosed variable placeholder without reporting it
    // twice. Internal guards accept omitted term parameters deliberately.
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

/** Resolve a select expression to the member object. */
function resolveSelectExpression(
  scope: Scope,
  { selector, variants, star }: SelectExpression
): FluentValue {
  const before = scope.errors?.length ?? 0;
  const sel = resolveExpression(scope, selector);
  // A reported failure must not execute a default branch. An omitted
  // term-local selector has no diagnostic and may still choose its default.
  if ((scope.errors?.length ?? 0) !== before) return "";
  if (sel instanceof FluentNone) {
    return getDefault(scope, variants, star);
  }

  // Match the selector against keys of each variant, in order.
  for (const variant of variants) {
    scope.consumeStep();
    const key = resolveExpression(scope, variant.key);
    if (match(scope, sel, key)) {
      return resolvePattern(scope, variant.value);
    }
  }

  return getDefault(scope, variants, star);
}

/** Resolve a pattern (a complex string with placeables). */
function resolveComplexPattern(scope: Scope, ptn: ComplexPattern): FluentValue {
  if (scope.dirty.has(ptn)) {
    scope.reportError(new RangeError("Cyclic reference"));
    return new FluentNone();
  }
  scope.dirty.add(ptn);
  const result: string[] = [];
  let remaining = MAX_FORMATTED_BYTES;
  const append = (value: string) => {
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

function resolvePattern(scope: Scope, value: Pattern): FluentValue {
  // Resolve a simple pattern.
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
  public bundle: FluentBundle;
  /** The list of errors collected while resolving. */
  public errors: Array<Error> | null;
  /** A dict of developer-provided variables. */
  public args: Record<string, FluentVariable> | null;
  /**
   * The Set of patterns already encountered during this resolution.
   * Used to detect and prevent cyclic resolutions.
   * @ignore
   */
  public dirty: WeakSet<ComplexPattern> = new WeakSet();
  /** A dict of parameters passed to a TermReference. */
  public params: Record<string, FluentVariable> | null = null;
  /**
   * The running count of placeables resolved so far.
   * Used to detect the Billion Laughs and Quadratic Blowup attacks.
   * @ignore
   */
  public placeables: number = 0;
  private remainingSteps = MAX_RESOLUTION_STEPS;
  private remainingArguments = MAX_FORMATTED_BYTES;
  private remainingDiagnostics = MAX_FORMATTED_BYTES;
  private expressionDepth = 0;

  consumeStep(): void {
    if (this.remainingSteps === 0) throw new ResolverLimitError('Fluent resolution exceeds the 4096-step budget');
    this.remainingSteps--;
  }

  consumePlaceable(): void {
    if (this.placeables === MAX_PLACEABLES) throw new ResolverLimitError('Too many placeables expanded: max allowed is 100');
    this.placeables++;
  }

  enterExpression(): void {
    if (this.expressionDepth === MAX_EXPRESSION_DEPTH) throw new ResolverLimitError('Fluent expression depth exceeds 100');
    this.expressionDepth++;
  }

  leaveExpression(): void {
    this.expressionDepth--;
  }

  chargeArgument(value: string): void {
    this.remainingArguments -= boundedUtf8Length(value, this.remainingArguments);
  }

  constructor(
    bundle: FluentBundle,
    errors: Array<Error> | null,
    args: Record<string, FluentVariable> | null
  ) {
    this.bundle = bundle;
    this.errors = errors;
    this.args = args;
  }

  reportError(error: unknown): void {
    if (error instanceof ResolverLimitError || !this.errors || !(error instanceof Error)) {
      throw error;
    }
    // Retained diagnostic messages share a separate per-resolution budget.
    // Host-owned Error stacks and arbitrary cause objects are not sized here.
    this.remainingDiagnostics -= boundedUtf8Length(error.message, this.remainingDiagnostics);
    this.errors.push(error);
  }

  memoizeIntlObject(
    ctor: typeof Intl.NumberFormat,
    opts: Intl.NumberFormatOptions
  ): Intl.NumberFormat;
  memoizeIntlObject(
    ctor: typeof Intl.DateTimeFormat,
    opts: Intl.DateTimeFormatOptions
  ): Intl.DateTimeFormat;
  memoizeIntlObject(
    ctor: typeof Intl.PluralRules,
    opts: Intl.PluralRulesOptions
  ): Intl.PluralRules;
  memoizeIntlObject(
    ctor:
      | typeof Intl.NumberFormat
      | typeof Intl.DateTimeFormat
      | typeof Intl.PluralRules,
    opts: Intl.NumberFormatOptions &
      Intl.DateTimeFormatOptions &
      Intl.PluralRulesOptions
  ): Intl.NumberFormat | Intl.DateTimeFormat | Intl.PluralRules {
    let cache = this.bundle._intls.get(ctor);
    if (!cache) {
      cache = {};
      this.bundle._intls.set(ctor, cache);
    }
    const id = JSON.stringify(opts);
    if (Object.hasOwn(cache, id)) return cache[id];
    // The three Intl constructor overload sets have no common construct
    // signature in TypeScript 7. Dispatch to the concrete built-in instead
    // of casting the union to an unchecked constructor.
    const formatter = ctor === Intl.NumberFormat
      ? new Intl.NumberFormat(this.bundle.locales, opts)
      : ctor === Intl.DateTimeFormat
        ? new Intl.DateTimeFormat(this.bundle.locales, opts)
        : new Intl.PluralRules(this.bundle.locales, opts);
    // Dynamic caller options can create an unlimited number of signatures.
    // Keep existing hot entries; excess or oversized keys are uncached.
    if (id.length <= MAX_INTL_CACHE_KEY_LENGTH &&
        Object.keys(cache).length < MAX_INTL_CACHE_ENTRIES) {
      cache[id] = formatter;
    }
    return formatter;
  }
}


// These names cannot be authored by the FTL parser. Keep them shared with
// cache.ts, which inserts the checks into the parsed runtime AST.
export const SELECT_GUARD = '#next-fluent-numeric-selector';
export const VALUE_GUARD = '#next-fluent-required-value';

/** Only library-created bundles use this pinned resolver patch. */
export class ScopedFluentBundle extends FluentBundle {
  private sharedCatalog = false;

  /** @internal Published source-aware snapshots must not be modified. */
  sealSharedCatalog(): void {
    this.sharedCatalog = true;
    Object.freeze(this.locales);
    Object.freeze(this._functions);
    // Intl memoization still mutates the existing _intls Map. Freezing the
    // instance prevents replacing its configuration or resolver methods.
    Object.freeze(this);
  }

  override addResource(...args: Parameters<FluentBundle['addResource']>): ReturnType<FluentBundle['addResource']> {
    if (this.sharedCatalog) {
      throw new TypeError('[next-fluent] Shared Fluent bundles are read-only; use disableCache: true to add resources.');
    }
    return super.addResource(...args);
  }

  override formatPattern(
    pattern: Pattern,
    args: Record<string, FluentVariable> | null = null,
    errors: Error[] | null = null
  ): string {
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
        // Errors thrown by a value's formatter also obey diagnostic limits.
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
