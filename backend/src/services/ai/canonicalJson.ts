/**
 * RFC 8785 JSON Canonicalization Scheme (JCS).
 *
 * This module is backend-only. It deliberately accepts JSON-compatible plain
 * data and rejects values that JSON.stringify would silently coerce or omit.
 */

function assertWellFormedUnicode(value: string, path: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new TypeError(`Invalid unpaired high surrogate at ${path}`);
      }
      index += 1;
    } else if (unit >= 0xdc00 && unit <= 0xdfff) {
      throw new TypeError(`Invalid unpaired low surrogate at ${path}`);
    }
  }
}

function canonicalizeValue(
  value: unknown,
  path: string,
  active: Set<object>,
): string {
  if (value === null) return 'null';

  switch (typeof value) {
    case 'string':
      assertWellFormedUnicode(value, path);
      return JSON.stringify(value);
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number': {
      if (!Number.isFinite(value)) {
        throw new TypeError(`Non-finite number at ${path}`);
      }
      // ECMAScript Number::toString is the numeric serialization required by JCS.
      // JSON.stringify(-0) also produces the required canonical representation "0".
      const encoded = JSON.stringify(value);
      if (encoded === undefined) {
        throw new TypeError(`Unsupported number at ${path}`);
      }
      return encoded;
    }
    case 'undefined':
    case 'bigint':
    case 'function':
    case 'symbol':
      throw new TypeError(`Unsupported JSON value at ${path}: ${typeof value}`);
    case 'object':
      break;
    default:
      throw new TypeError(`Unsupported JSON value at ${path}`);
  }

  const objectValue = value as object;
  if (active.has(objectValue)) {
    throw new TypeError(`Circular reference at ${path}`);
  }
  active.add(objectValue);

  try {
    if (Array.isArray(value)) {
      const ownKeys = Reflect.ownKeys(value);
      for (const key of ownKeys) {
        if (key === 'length') continue;
        if (typeof key !== 'string' || !/^(0|[1-9][0-9]*)$/.test(key)) {
          throw new TypeError(`Non-index array property at ${path}`);
        }
        const index = Number(key);
        if (!Number.isSafeInteger(index) || index >= value.length) {
          throw new TypeError(`Invalid array index at ${path}`);
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
          throw new TypeError(`Unsupported array property at ${path}[${key}]`);
        }
      }

      const items: string[] = [];
      for (let index = 0; index < value.length; index += 1) {
        if (!Object.prototype.hasOwnProperty.call(value, index)) {
          throw new TypeError(`Sparse array entry at ${path}[${index}]`);
        }
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor || !('value' in descriptor)) {
          throw new TypeError(`Accessor array entry at ${path}[${index}]`);
        }
        items.push(canonicalizeValue(descriptor.value, `${path}[${index}]`, active));
      }
      return '[' + items.join(',') + ']';
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(`Non-plain object at ${path}`);
    }

    const ownKeys = Reflect.ownKeys(value);
    if (ownKeys.some((key) => typeof key !== 'string')) {
      throw new TypeError(`Symbol property at ${path}`);
    }

    const keys = ownKeys as string[];
    for (const key of keys) {
      assertWellFormedUnicode(key, `${path}.[key]`);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor || !descriptor.enumerable || !('value' in descriptor)) {
        throw new TypeError(`Accessor or non-enumerable property at ${path}.${key}`);
      }
    }

    // Array.prototype.sort's default ordering compares UTF-16 code units, as JCS requires.
    keys.sort();
    const members = keys.map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
      return JSON.stringify(key) + ':' +
        canonicalizeValue(descriptor.value, `${path}.${key}`, active);
    });
    return '{' + members.join(',') + '}';
  } finally {
    active.delete(objectValue);
  }
}

/**
 * Returns RFC 8785 JCS canonical JSON for a JSON-compatible value.
 *
 * Undefined members, accessors, sparse arrays, non-plain objects, non-finite
 * numbers, cycles, symbols, BigInt, and malformed Unicode are rejected.
 */
export function canonicalizeRfc8785(value: unknown): string {
  return canonicalizeValue(value, '$', new Set<object>());
}
