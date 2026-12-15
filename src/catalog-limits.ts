// Shared browser/build-time admission limits. No reference parser or Node APIs.
export const MAX_FTL_RESOURCE_BYTES = 4 * 1024 * 1024;
export const MAX_FTL_CATALOG_BYTES = 32 * 1024 * 1024;
export const MAX_FTL_RESOURCES = 512;
const MAX_FTL_DEPTH = 64;

export function resourceBytes(source: string): number {
  const fail = () => new RangeError('[next-fluent] FTL resource exceeds the 4194304-byte limit.');
  if (source.length > MAX_FTL_RESOURCE_BYTES) throw fail();
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c < 0x80) bytes++;
    else if (c < 0x800) bytes += 2;
    else if (c >= 0xd800 && c <= 0xdbff &&
             source.charCodeAt(i + 1) >= 0xdc00 && source.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > MAX_FTL_RESOURCE_BYTES) throw fail();
  }
  return bytes;
}

export function checkSourceEnvelope(source: string | readonly string[]): number {
  if (typeof source === 'string') {
    return resourceBytes(source);
  }
  if (source.length > MAX_FTL_RESOURCES) {
    throw new RangeError('[next-fluent] FTL catalog exceeds the 512-resource limit.');
  }
  let total = 0;
  for (const part of source) {
    total += resourceBytes(part);
    if (total > MAX_FTL_CATALOG_BYTES) {
      throw new RangeError('[next-fluent] FTL catalog exceeds the 33554432-byte limit.');
    }
  }
  return total;
}

// Lexical preflight, not an FTL parser. Only count expression delimiters:
// ordinary pattern prose, comments and quoted literals cannot add frames.
// Select bodies return to pattern mode until their closing brace.
export function checkFtlDepth(source: string): void {
  const stack: ('expression' | 'arguments' | 'variants')[] = [];
  let quoted = false;
  const entryStart = /-?[A-Za-z][\w-]* *=/y;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const lineStart = i === 0 || source[i - 1] === '\n';
    if (lineStart) entryStart.lastIndex = i;
    if (lineStart && (c === '#' || entryStart.test(source))) {
      // Upstream recovers at column-zero entries, even after malformed input.
      stack.length = 0;
      quoted = false;
      if (c === '#') {
        const next = source.indexOf('\n', i);
        if (next < 0) return;
        i = next;
        continue;
      }
    }
    if (quoted) {
      if (c === '\\' && source[i + 1] !== '\n' && source[i + 1] !== '\r') i++;
      else if (c === '"' || c === '\n' || c === '\r') quoted = false;
      continue;
    }
    const top = stack[stack.length - 1];
    if (c === '{') stack.push('expression');
    else if (c === '}' && (top === 'expression' || top === 'variants')) stack.pop();
    else if (top === 'expression' || top === 'arguments') {
      if (c === '"') quoted = true;
      else if (c === '(') stack.push('arguments');
      else if (c === ')' && top === 'arguments') stack.pop();
      else if (c === '-' && source[i + 1] === '>' && top === 'expression') {
        stack[stack.length - 1] = 'variants';
        i++;
      }
    }
    if (stack.length > MAX_FTL_DEPTH) {
      throw new RangeError('[next-fluent] Catalog is nested too deeply for the FTL parser (maximum 64 frames).');
    }
  }
}
