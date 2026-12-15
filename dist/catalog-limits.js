const MAX_FTL_RESOURCE_BYTES = 4 * 1024 * 1024;
const MAX_FTL_CATALOG_BYTES = 32 * 1024 * 1024;
const MAX_FTL_RESOURCES = 512;
const MAX_FTL_DEPTH = 64;
function resourceBytes(source) {
  const fail = () => new RangeError("[next-fluent] FTL resource exceeds the 4194304-byte limit.");
  if (source.length > MAX_FTL_RESOURCE_BYTES) throw fail();
  let bytes = 0;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    if (c < 128) bytes++;
    else if (c < 2048) bytes += 2;
    else if (c >= 55296 && c <= 56319 && source.charCodeAt(i + 1) >= 56320 && source.charCodeAt(i + 1) <= 57343) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > MAX_FTL_RESOURCE_BYTES) throw fail();
  }
  return bytes;
}
function checkSourceEnvelope(source) {
  if (typeof source === "string") {
    return resourceBytes(source);
  }
  if (source.length > MAX_FTL_RESOURCES) {
    throw new RangeError("[next-fluent] FTL catalog exceeds the 512-resource limit.");
  }
  let total = 0;
  for (const part of source) {
    total += resourceBytes(part);
    if (total > MAX_FTL_CATALOG_BYTES) {
      throw new RangeError("[next-fluent] FTL catalog exceeds the 33554432-byte limit.");
    }
  }
  return total;
}
function checkFtlDepth(source) {
  const stack = [];
  let quoted = false;
  const entryStart = /-?[A-Za-z][\w-]* *=/y;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const lineStart = i === 0 || source[i - 1] === "\n";
    if (lineStart) entryStart.lastIndex = i;
    if (lineStart && (c === "#" || entryStart.test(source))) {
      stack.length = 0;
      quoted = false;
      if (c === "#") {
        const next = source.indexOf("\n", i);
        if (next < 0) return;
        i = next;
        continue;
      }
    }
    if (quoted) {
      if (c === "\\" && source[i + 1] !== "\n" && source[i + 1] !== "\r") i++;
      else if (c === '"' || c === "\n" || c === "\r") quoted = false;
      continue;
    }
    const top = stack[stack.length - 1];
    if (c === "{") stack.push("expression");
    else if (c === "}" && (top === "expression" || top === "variants")) stack.pop();
    else if (top === "expression" || top === "arguments") {
      if (c === '"') quoted = true;
      else if (c === "(") stack.push("arguments");
      else if (c === ")" && top === "arguments") stack.pop();
      else if (c === "-" && source[i + 1] === ">" && top === "expression") {
        stack[stack.length - 1] = "variants";
        i++;
      }
    }
    if (stack.length > MAX_FTL_DEPTH) {
      throw new RangeError("[next-fluent] Catalog is nested too deeply for the FTL parser (maximum 64 frames).");
    }
  }
}
export {
  MAX_FTL_CATALOG_BYTES,
  MAX_FTL_RESOURCES,
  MAX_FTL_RESOURCE_BYTES,
  checkFtlDepth,
  checkSourceEnvelope,
  resourceBytes
};
